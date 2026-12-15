package fsutil

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"time"
)

var ErrDataUnavailable = errors.New("projects data directory is unavailable")

func Stamp() string {
	return time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
}

func atomicProjectsWrite(path string, data []byte) error {
	return AtomicWriteMode(path, data, 0o600)
}

func AtomicWriteMode(path string, data []byte, mode os.FileMode) error {
	directory := filepath.Dir(path)
	if err := os.MkdirAll(directory, 0o755); err != nil {
		return err
	}
	temporary, err := os.CreateTemp(directory, ".projects-*.tmp")
	if err != nil {
		return err
	}
	temporaryPath := temporary.Name()
	defer os.Remove(temporaryPath)

	if err := temporary.Chmod(mode); err != nil {
		_ = temporary.Close()
		return err
	}
	if _, err := temporary.Write(data); err != nil {
		_ = temporary.Close()
		return err
	}
	if err := temporary.Sync(); err != nil {
		_ = temporary.Close()
		return err
	}
	if err := temporary.Close(); err != nil {
		return err
	}
	if err := os.Rename(temporaryPath, path); err != nil {
		return err
	}
	if handle, err := os.Open(directory); err == nil {
		_ = handle.Sync()
		_ = handle.Close()
	}
	return nil
}

func AtomicWriteJSON(path string, value any) error {
	return AtomicWriteJSONMode(path, value, 0o600)
}

func AtomicWriteJSONMode(path string, value any, mode os.FileMode) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	data = append(data, '\n')
	return AtomicWriteMode(path, data, mode)
}

func RandomID(prefix string, byteLength int) (string, error) {
	buffer := make([]byte, byteLength)
	if _, err := rand.Read(buffer); err != nil {
		return "", err
	}
	return prefix + hex.EncodeToString(buffer), nil
}

func DataRoot() string {
	if dataDir := os.Getenv("ASSETS_TOOLBOX_DATA"); dataDir != "" {
		return dataDir
	}
	configDir, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(configDir, "assets-toolbox")
}
