package projects

import "github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"

// replaceAssetLocked overwrites the asset that has this name and the same
// origin tool, in place: same id, same file, new bytes. found is false when
// there is no such asset (or it predates the readable file layout), and the
// caller adds a new one instead. The caller holds the store lock and saves
// the index.
func replaceAssetLocked(scope projectScope, index *AssetIndex, name string, payload addAssetRequest,
	mime string, contents []byte, hash string) (AssetRecord, bool, error) {
	for i := range index.Assets {
		record := &index.Assets[i]
		if record.Name != name || record.Path == "" || originTool(record.Origin) != originTool(payload.Origin) {
			continue
		}
		file, err := assetFilePath(scope, *record)
		if err != nil {
			return AssetRecord{}, false, err
		}
		if err := fsutil.AtomicWriteMode(file, contents, projectsFileMode(scope)); err != nil {
			return AssetRecord{}, false, err
		}
		record.Mime = mime
		record.Bytes = int64(len(contents))
		record.Hash = hash
		record.Width, record.Height = payload.Width, payload.Height
		return *record, true, nil
	}
	return AssetRecord{}, false, nil
}

func originTool(origin *AssetOrigin) string {
	if origin == nil {
		return ""
	}
	return origin.Tool
}
