package main

import (
	"net/http"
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

func unsafeProjectsRequestPath(r *http.Request) bool {
	escaped := strings.ToLower(r.URL.EscapedPath())
	for _, fragment := range []string{"%2f", "%5c", "%00", "%2e%2e"} {
		if strings.Contains(escaped, fragment) {
			return true
		}
	}
	decoded := r.URL.Path
	if strings.ContainsAny(decoded, "\\\x00") {
		return true
	}
	for _, segment := range strings.Split(decoded, "/") {
		if segment == "." || segment == ".." {
			return true
		}
	}
	return false
}
