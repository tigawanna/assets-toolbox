package app

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
)

// "Follow agent" is on unless the user turns it off. It opens a tool's page in
// the window just before an agent edits it, so the edit happens on screen. The
// agent's MCP server is normally a separate process, so the two talk through
// small files in <data>/mcp/follow: the server writes <id>.request.json, the
// window answers in <id>.reply.json, and the server deletes both. An edit is only ever delayed, never refused: with no
// window running, or a page that will not open, it goes ahead.

const (
	// followSetting mirrors FOLLOW_AGENT_KEY in frontend/src/lib/follow-agent.ts.
	followSetting = "assets-toolbox-follow-agent"
	// agentEditEvent asks the frontend to show one of a project's tool pages.
	agentEditEvent = "agent:edit"

	followPoll       = 100 * time.Millisecond
	followStaleAfter = 30 * time.Second
	// After an edit that no window answered, edits skip the wait for this long,
	// so an agent working with the app closed is not slowed down every time.
	followNoWindowFor = 30 * time.Second
)

// followTiming is a struct so tests can shorten it.
type followTiming struct {
	answer  time.Duration // how long an edit waits for a window to answer at all
	open    time.Duration // how long a window may take to show the page
	settle  time.Duration // pause on the freshly opened page, so "before" is seen
	session time.Duration // edits this close together are one run of edits
}

var defaultFollowTiming = followTiming{
	answer: 1200 * time.Millisecond, open: 6 * time.Second,
	settle: 700 * time.Millisecond, session: time.Minute,
}

type followRequest struct {
	ProjectID string    `json:"projectId"`
	Page      string    `json:"page"` // tool slug in the page's URL
	At        time.Time `json:"at"`
}

type followReply struct {
	Ready bool `json:"ready"` // false: a window is opening the page
}

func followDir() string { return filepath.Join(fsutil.DataRoot(), "mcp", "follow") }

func (a *App) followEnabled() bool {
	return a.settings != nil && a.settings.Bool(followSetting, true)
}

// showPageBeforeEdit is the agent's side. It returns once the page is on
// screen, or when waiting any longer is pointless.
func (a *App) showPageBeforeEdit(projectID, page string) {
	// A quiet call leaves the window alone. At worst another agent's edit in the
	// same instant does not open its page either. The social card is the
	// exception: only its page can draw the PNG.
	if a.quietCalls.Load() > 0 && page != "og" {
		return
	}
	if !a.followEnabled() || time.Now().UnixNano() < a.followNoWindowUntil.Load() {
		return
	}
	if _, err := a.projectsCall(http.MethodGet, "/api/projects/"+projectID, nil); err != nil {
		return // the edit itself reports the unknown project
	}
	id, err := fsutil.RandomID("f_", 8)
	if err != nil {
		return
	}
	requestPath := filepath.Join(followDir(), id+".request.json")
	replyPath := filepath.Join(followDir(), id+".reply.json")
	request := followRequest{ProjectID: projectID, Page: page, At: time.Now().UTC()}
	if err := fsutil.AtomicWriteJSONMode(requestPath, request, 0o600); err != nil {
		return
	}
	defer func() {
		_ = os.Remove(requestPath)
		_ = os.Remove(replyPath)
	}()

	deadline := time.Now().Add(a.followTiming.answer)
	opening := false
	for time.Now().Before(deadline) {
		var reply followReply
		if readJSONFile(replyPath, &reply) == nil {
			if reply.Ready {
				return
			}
			if !opening {
				opening = true
				deadline = time.Now().Add(a.followTiming.open + a.followTiming.settle)
			}
		}
		time.Sleep(followPoll)
	}
	if !opening {
		a.followNoWindowUntil.Store(time.Now().Add(followNoWindowFor).UnixNano())
	}
}

// follower is the window's side of the handshake.
type follower struct {
	app      *App
	mu       sync.Mutex
	answered map[string]bool      // request ids already taken
	lastEdit map[string]time.Time // project id and page -> latest edit
}

func newFollower(a *App) *follower {
	return &follower{app: a, answered: map[string]bool{}, lastEdit: map[string]time.Time{}}
}

func (f *follower) run(ctx context.Context) {
	ticker := time.NewTicker(followPoll)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			f.poll(ctx)
		}
	}
}

func (f *follower) poll(ctx context.Context) {
	entries, err := os.ReadDir(followDir())
	if err != nil {
		return
	}
	pending := map[string]bool{}
	for _, entry := range entries {
		id, isRequest := strings.CutSuffix(entry.Name(), ".request.json")
		if !isRequest {
			continue
		}
		pending[id] = true
		f.mu.Lock()
		taken := f.answered[id]
		f.answered[id] = true
		f.mu.Unlock()
		if taken {
			continue
		}
		path := filepath.Join(followDir(), entry.Name())
		var request followRequest
		if readJSONFile(path, &request) != nil {
			continue
		}
		if time.Since(request.At) > followStaleAfter {
			_ = os.Remove(path) // left by an MCP server that was killed
			_ = os.Remove(filepath.Join(followDir(), id+".reply.json"))
			continue
		}
		go f.answer(ctx, id, request)
	}
	f.mu.Lock()
	for id := range f.answered {
		if !pending[id] {
			delete(f.answered, id)
		}
	}
	f.mu.Unlock()
}

func (f *follower) answer(ctx context.Context, id string, request followRequest) {
	if !f.app.followEnabled() {
		return
	}
	key := request.ProjectID + "/" + request.Page
	f.mu.Lock()
	sameRun := time.Since(f.lastEdit[key]) < f.app.followTiming.session
	f.lastEdit[key] = time.Now()
	f.mu.Unlock()

	reply := func(ready bool) {
		_ = fsutil.AtomicWriteJSONMode(
			filepath.Join(followDir(), id+".reply.json"), followReply{Ready: ready}, 0o600)
	}
	// Someone who left the page during a run of edits is not dragged back to it.
	if sameRun || f.app.projects.PageOpen(request.ProjectID, request.Page) {
		reply(true)
		return
	}
	reply(false)
	f.app.emit(ctx, agentEditEvent, map[string]any{
		"projectId": request.ProjectID, "page": request.Page,
	})
	for deadline := time.Now().Add(f.app.followTiming.open); time.Now().Before(deadline); {
		if f.app.projects.PageOpen(request.ProjectID, request.Page) {
			time.Sleep(f.app.followTiming.settle)
			break
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(followPoll):
		}
	}
	// The server may have stopped waiting and cleaned up; leave nothing behind.
	if _, err := os.Stat(filepath.Join(followDir(), id+".request.json")); err == nil {
		reply(true)
	}
}

func readJSONFile(path string, target any) error {
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	return json.Unmarshal(data, target)
}
