package projects

import (
	"encoding/base64"
	"errors"
	"net/http"
	"os"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/httpx"
)

// Asset blobs, single-asset routes and moving assets between projects.

func newUnusedAssetID(used map[string]bool) (string, error) {
	for range 16 {
		assetID, err := fsutil.RandomID("a_", 8)
		if err != nil {
			return "", err
		}
		if !used[assetID] {
			used[assetID] = true
			return assetID, nil
		}
	}
	return "", errors.New("could not generate an asset id")
}

func (s *Store) handleAssetBlob(w http.ResponseWriter, r *http.Request, projectID, assetID string) {
	if r.Method != http.MethodGet {
		httpx.WriteMethodError(w, http.MethodGet)
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	manifest, err := s.loadManifestLocked(projectID)
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	if manifest == nil {
		httpx.WriteError(w, http.StatusNotFound, errProjectNotFound.Error())
		return
	}
	index, err := s.loadAssetIndexLocked(projectID)
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	var record *AssetRecord
	for i := range index.Assets {
		if index.Assets[i].ID == assetID {
			record = &index.Assets[i]
			break
		}
	}
	if record == nil {
		httpx.WriteError(w, http.StatusNotFound, errAssetNotFound.Error())
		return
	}
	file, err := assetFilePath(s.scopePath(projectID), *record)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, err.Error())
		return
	}
	contents, err := os.ReadFile(file)
	if errors.Is(err, os.ErrNotExist) {
		httpx.WriteError(w, http.StatusNotFound, "asset blob not found")
		return
	}
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"base64": base64.StdEncoding.EncodeToString(contents)})
}

func (s *Store) handleProjectAsset(w http.ResponseWriter, r *http.Request, projectID, assetID string) {
	if r.Method != http.MethodDelete {
		httpx.WriteMethodError(w, http.MethodDelete)
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	manifest, err := s.loadManifestLocked(projectID)
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	if manifest == nil {
		httpx.WriteError(w, http.StatusNotFound, errProjectNotFound.Error())
		return
	}
	index, err := s.loadAssetIndexLocked(projectID)
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	var removed *AssetRecord
	remaining := make([]AssetRecord, 0, len(index.Assets))
	for _, asset := range index.Assets {
		if asset.ID == assetID {
			removed = &asset
			continue
		}
		remaining = append(remaining, asset)
	}
	if removed == nil {
		httpx.WriteError(w, http.StatusNotFound, errAssetNotFound.Error())
		return
	}
	index.Assets = remaining
	if err := s.saveAssetIndexLocked(projectID, index); err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	removeAssetFileIfUnused(s.scopePath(projectID), *removed, remaining)
	if err := s.touchProjectLocked(projectID); err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func indexHasHash(index AssetIndex, hash string) bool {
	for _, asset := range index.Assets {
		if asset.Hash == hash {
			return true
		}
	}
	return false
}

func (s *Store) handleAssetMove(w http.ResponseWriter, r *http.Request, sourceID string) {
	if r.Method != http.MethodPost {
		httpx.WriteMethodError(w, http.MethodPost)
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	var payload assetMoveRequest
	if err := httpx.DecodeBody(r.Body, httpx.MaxJSONBody, &payload); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, err.Error())
		return
	}
	if payload.Mode != "copy" && payload.Mode != "move" {
		httpx.WriteError(w, http.StatusBadRequest, "mode must be copy or move")
		return
	}
	if !validProjectID(payload.TargetProjectID) {
		httpx.WriteError(w, http.StatusBadRequest, "invalid targetProjectId")
		return
	}
	targetID := payload.TargetProjectID
	sourceManifest, err := s.loadManifestLocked(sourceID)
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	if sourceManifest == nil {
		httpx.WriteError(w, http.StatusNotFound, errProjectNotFound.Error())
		return
	}
	targetManifest, err := s.loadManifestLocked(targetID)
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	if targetManifest == nil {
		httpx.WriteError(w, http.StatusNotFound, errProjectNotFound.Error())
		return
	}

	sourceIndex, err := s.loadAssetIndexLocked(sourceID)
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	byID := make(map[string]AssetRecord, len(sourceIndex.Assets))
	for _, asset := range sourceIndex.Assets {
		byID[asset.ID] = asset
	}
	selected := make(map[string]bool, len(payload.AssetIDs))
	for _, assetID := range payload.AssetIDs {
		if !validAssetID(assetID) {
			httpx.WriteError(w, http.StatusBadRequest, "invalid asset id")
			return
		}
		if _, ok := byID[assetID]; !ok {
			httpx.WriteError(w, http.StatusNotFound, errAssetNotFound.Error())
			return
		}
		selected[assetID] = true
	}
	if payload.IncludeDerived {
		for changed := true; changed; {
			changed = false
			for _, asset := range sourceIndex.Assets {
				if asset.Origin == nil || asset.Origin.DerivedFrom == "" {
					continue
				}
				if selected[asset.Origin.DerivedFrom] && !selected[asset.ID] {
					selected[asset.ID] = true
					changed = true
				}
			}
		}
	}

	ordered := make([]AssetRecord, 0, len(selected))
	for _, asset := range sourceIndex.Assets {
		if selected[asset.ID] {
			ordered = append(ordered, asset)
		}
	}

	if payload.Mode == "move" {
		for _, asset := range ordered {
			referenced, err := s.documentReferencesAssetLocked(sourceID, asset.ID)
			if err != nil {
				writeProjectsStoreError(w, err)
				return
			}
			if referenced {
				httpx.WriteError(w, http.StatusConflict, "asset is referenced by a tool document")
				return
			}
		}
	}

	targetIndex, err := s.loadAssetIndexLocked(targetID)
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	used := make(map[string]bool, len(targetIndex.Assets))
	for _, asset := range targetIndex.Assets {
		used[asset.ID] = true
	}
	idMap := make(map[string]string, len(ordered))
	created := make([]AssetRecord, 0, len(ordered))
	for _, asset := range ordered {
		targetPath := asset.Path
		if sourceID != targetID {
			source, err := assetFilePath(s.scopePath(sourceID), asset)
			if err != nil {
				writeProjectsStoreError(w, err)
				return
			}
			contents, err := os.ReadFile(source)
			if err != nil {
				writeProjectsStoreError(w, err)
				return
			}
			targetPath, err = placeAssetFile(s.scopePath(targetID), assetFolderFor(asset.Origin),
				asset.Name, asset.Mime, contents)
			if err != nil {
				writeProjectsStoreError(w, err)
				return
			}
		}
		assetID, err := newUnusedAssetID(used)
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}

		copyRecord := asset
		if asset.Origin != nil {
			origin := *asset.Origin
			copyRecord.Origin = &origin
		}
		copyRecord.Tags = append([]string(nil), asset.Tags...)
		copyRecord.Refs = append([]ModuleRef(nil), asset.Refs...)
		copyRecord.ID = assetID
		copyRecord.ProjectID = targetID
		copyRecord.Path = targetPath
		idMap[asset.ID] = assetID
		created = append(created, copyRecord)
	}
	for i := range created {
		if created[i].Origin != nil && created[i].Origin.DerivedFrom != "" {
			if mapped, ok := idMap[created[i].Origin.DerivedFrom]; ok {
				created[i].Origin.DerivedFrom = mapped
			}
		}
	}

	remaining := make([]AssetRecord, 0, len(sourceIndex.Assets))
	for _, asset := range sourceIndex.Assets {
		if !selected[asset.ID] {
			remaining = append(remaining, asset)
		}
	}

	if sourceID == targetID {
		final := append(remaining, created...)
		sourceIndex.Assets = final
		if err := s.saveAssetIndexLocked(sourceID, sourceIndex); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		if err := s.touchProjectLocked(sourceID); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
	} else {
		if payload.Mode == "move" {
			sourceIndex.Assets = remaining
			if err := s.saveAssetIndexLocked(sourceID, sourceIndex); err != nil {
				writeProjectsStoreError(w, err)
				return
			}
			for _, asset := range ordered {
				removeAssetFileIfUnused(s.scopePath(sourceID), asset, sourceIndex.Assets)
			}
			if err := s.touchProjectLocked(sourceID); err != nil {
				writeProjectsStoreError(w, err)
				return
			}
		}
		targetIndex.Assets = append(targetIndex.Assets, created...)
		if err := s.saveAssetIndexLocked(targetID, targetIndex); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		if err := s.touchProjectLocked(targetID); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"assets": created})
}
