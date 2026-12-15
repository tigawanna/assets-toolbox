package projects

import (
	"path/filepath"
	"strings"
)

// Input validation for project ids, hashes, tool names and request paths.

// ---------- validation ----------

func validProjectID(id string) bool {
	return projectIDPattern.MatchString(id) && safeProjectsSegment(id)
}

func validAssetID(id string) bool {
	return assetIDPattern.MatchString(id) && safeProjectsSegment(id)
}

func validProjectsHash(hash string) bool {
	return sha256Pattern.MatchString(hash) && safeProjectsSegment(hash)
}

func validProjectsTool(tool string) bool {
	return projectsToolIDs[tool] && safeProjectsSegment(tool)
}

func safeProjectsSegment(segment string) bool {
	if segment == "" || segment == "." || segment == ".." {
		return false
	}
	if strings.ContainsAny(segment, "/\\\x00") || strings.Contains(segment, "..") {
		return false
	}
	if filepath.IsAbs(segment) || filepath.VolumeName(segment) != "" {
		return false
	}
	return filepath.Clean(segment) == segment
}

func cleanProjectsName(name string) (string, bool) {
	name = strings.TrimSpace(name)
	if name == "" || name == "." || name == ".." || strings.ContainsAny(name, "/\\\x00") {
		return "", false
	}
	return name, true
}
