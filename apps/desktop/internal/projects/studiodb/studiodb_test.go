package studiodb

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/liustack/sqlite"
)

// A studio.sqlite written before goose (by an older desktop build or by npx
// Studio) already has the tables but no goose_db_version. Opening it must adopt
// the tables and keep their rows.
func TestOpenAdoptsPreGooseDatabase(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "studio.sqlite")

	legacy, err := sqlite.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	for _, statement := range []string{
		`CREATE TABLE nodes (id TEXT PRIMARY KEY, body TEXT NOT NULL)`,
		`INSERT INTO nodes (id, body) VALUES ('n1', '{"id":"n1"}')`,
	} {
		if _, err := legacy.ExecContext(ctx, statement); err != nil {
			t.Fatal(err)
		}
	}
	if err := legacy.Close(); err != nil {
		t.Fatal(err)
	}

	db, err := Open(ctx, path)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer db.Close()

	var body string
	if err := db.QueryRowContext(ctx, `SELECT body FROM nodes WHERE id = 'n1'`).Scan(&body); err != nil {
		t.Fatalf("legacy row lost: %v", err)
	}
	var tables int
	if err := db.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM sqlite_master WHERE type = 'table'
		 AND name IN ('boards', 'assets', 'edit_log', 'studio_state', 'studio_keyframes', 'goose_db_version')`,
	).Scan(&tables); err != nil {
		t.Fatal(err)
	}
	if tables != 6 {
		t.Fatalf("tables after migrate = %d, want 6", tables)
	}

	// Reopening is a no-op migration.
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	again, err := Open(ctx, path)
	if err != nil {
		t.Fatalf("reopen: %v", err)
	}
	_ = again.Close()
}
