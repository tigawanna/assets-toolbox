package projects

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"time"
)

// Every tool except Screenshot Studio keeps its state in documents/<tool>.json.
// Open pages are kept in step with outside writes the same way boards are (see
// studio_watch.go): by looking at the file, so any writer in any process counts.

// maxDocumentBody leaves room for the pictures a social card embeds.
const maxDocumentBody = 32 << 20

// DocumentEditorHeader marks writes made by a page itself. The page already
// shows what it wrote, so those writes are not reported back to it.
const DocumentEditorHeader = "X-Document-Editor"

// DocumentBaseHeader carries the updatedAt a writer started from. If the saved
// document has moved on since, the write is refused with 409 so the writer can
// merge, instead of silently undoing someone else's change.
const DocumentBaseHeader = "X-Document-Base"

// DocumentChange tells an open page that its document moved on without it.
type DocumentChange struct {
	ProjectID string `json:"projectId"`
	Page      string `json:"page"`
	UpdatedAt string `json:"updatedAt"`
}

// pageDocuments lists pages that edit part of another tool's document.
var pageDocuments = map[string]string{"og": "brand"}

// PageDocument is the document behind a page: its own name, except for pages
// that share one.
func PageDocument(page string) string {
	if document, shared := pageDocuments[page]; shared {
		return document
	}
	return page
}

type pageKey struct{ projectID, page string }

type documentWatch struct {
	pages    int    // open copies of this page
	file     string // size and mtime of the document at the last look
	revision string // last state the page is known to have
}

// WatchDocument starts reporting outside changes to an open page. The first
// look always reports, which covers a write that landed while it was loading.
func (s *Store) WatchDocument(projectID, page string) {
	if !validProjectID(projectID) || !validProjectsTool(PageDocument(page)) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.documentWatches == nil {
		s.documentWatches = make(map[pageKey]*documentWatch)
	}
	key := pageKey{projectID, page}
	if s.documentWatches[key] == nil {
		s.documentWatches[key] = &documentWatch{}
	}
	s.documentWatches[key].pages++
}

// UnwatchDocument undoes one WatchDocument call.
func (s *Store) UnwatchDocument(projectID, page string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	key := pageKey{projectID, page}
	watch := s.documentWatches[key]
	if watch == nil {
		return
	}
	watch.pages--
	if watch.pages <= 0 {
		delete(s.documentWatches, key)
	}
}

// PageOpen reports whether a project's page is loaded and on screen. Pages in
// background tabs stop watching, so they do not count.
func (s *Store) PageOpen(projectID, page string) bool {
	if page == "studio" {
		return s.StudioOpen(projectID)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.documentWatches[pageKey{projectID, page}] != nil
}

// RunDocumentWatch calls onChange for every outside change to a watched page
// until ctx ends. onChange runs without the store lock held.
func (s *Store) RunDocumentWatch(ctx context.Context, interval time.Duration, onChange func(DocumentChange)) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			for _, change := range s.documentChanges() {
				onChange(change)
			}
		}
	}
}

func (s *Store) documentChanges() []DocumentChange {
	s.mu.Lock()
	defer s.mu.Unlock()
	var changes []DocumentChange
	for key, watch := range s.documentWatches {
		scope, err := s.scopeLocked(key.projectID)
		if err != nil {
			continue // folder missing for now, for example an unplugged drive
		}
		path := scope.documentPath(PageDocument(key.page))
		info, err := os.Stat(path)
		if err != nil {
			continue // nothing saved yet
		}
		file := fmt.Sprintf("%d:%d", info.Size(), info.ModTime().UnixNano())
		if file == watch.file {
			continue
		}
		data, err := os.ReadFile(path)
		if err != nil {
			continue // watch.file is unchanged, so retry
		}
		var record struct {
			UpdatedAt string `json:"updatedAt"`
		}
		if json.Unmarshal(data, &record) != nil {
			continue
		}
		watch.file = file
		if record.UpdatedAt == watch.revision {
			continue
		}
		watch.revision = record.UpdatedAt
		changes = append(changes, DocumentChange{
			ProjectID: key.projectID, Page: key.page, UpdatedAt: record.UpdatedAt,
		})
	}
	return changes
}

// RunLibraryWatch calls onChange when the active project's asset library
// changes on disk, for example because an agent added files to it.
func (s *Store) RunLibraryWatch(ctx context.Context, interval time.Duration, onChange func(projectID string)) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	var projectID, file string
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			active := s.ActiveProjectID()
			now := s.libraryFile(active)
			if active == projectID && now != file && now != "" {
				onChange(active)
			}
			projectID, file = active, now
		}
	}
}

// libraryFile is the size and mtime of a project's asset index, or "".
func (s *Store) libraryFile(projectID string) string {
	if projectID == "" {
		return ""
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	scope, err := s.scopeLocked(projectID)
	if err != nil {
		return ""
	}
	info, err := os.Stat(scope.assetsIndexPath())
	if err != nil {
		return ""
	}
	return fmt.Sprintf("%d:%d", info.Size(), info.ModTime().UnixNano())
}

// documentMovedOnLocked reports whether a write is based on an older version
// than the saved one. Call it with s.mu held.
func (s *Store) documentMovedOnLocked(r *http.Request, projectID, tool string) (bool, error) {
	base := r.Header.Get(DocumentBaseHeader)
	if base == "" {
		return false, nil
	}
	current, err := s.loadDocumentLocked(projectID, tool)
	if err != nil || current == nil {
		return false, err
	}
	return current.UpdatedAt != base, nil
}

// noteDocumentWriteLocked records a write by a page as already seen by it. Call
// it with s.mu held. The header names the page, because another page may show
// the same document and still needs to hear about the write.
func (s *Store) noteDocumentWriteLocked(r *http.Request, record ModuleRecord) {
	page := r.Header.Get(DocumentEditorHeader)
	if page == "" || PageDocument(page) != record.Tool {
		return
	}
	if watch := s.documentWatches[pageKey{record.ProjectID, page}]; watch != nil {
		watch.revision = record.UpdatedAt
	}
}
