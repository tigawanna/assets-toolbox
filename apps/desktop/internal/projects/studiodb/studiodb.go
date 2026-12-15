// Package studiodb opens a project's Screenshot Studio database
// (<project>/.assets-toolbox/studio.sqlite) with github.com/liustack/sqlite,
// brings its schema up to date with goose, and hands back sqlc's queries.
//
// SQL lives in migrations/ and queries/; sqlc generates the typed Go in
// studiogen/ (`sqlc generate` from apps/desktop, see sqlc.yaml).
package studiodb

import (
	"context"
	"database/sql"
	"embed"
	"fmt"
	"io/fs"

	"github.com/liustack/sqlite"
	"github.com/pressly/goose/v3"
)

// migrationsFS compiles every migration into the binary, so a shipped app
// never looks for .sql files on disk.
//
//go:embed migrations/*.sql
var migrationsFS embed.FS

// Open opens (creating if needed) the database at path and migrates it.
//
// liustack defaults to WAL and a 5 s busy_timeout, which keeps a separately
// launched npx Studio reading the same file from blocking. foreign_keys goes
// in the DSN so every pooled connection gets it.
func Open(ctx context.Context, path string) (*sql.DB, error) {
	db, err := sqlite.Open("file:" + path + "?_pragma=foreign_keys(1)")
	if err != nil {
		return nil, fmt.Errorf("studiodb: open: %w", err)
	}
	if err := migrate(ctx, db); err != nil {
		_ = db.Close()
		return nil, err
	}
	return db, nil
}

func migrate(ctx context.Context, db *sql.DB) error {
	migrations, err := fs.Sub(migrationsFS, "migrations")
	if err != nil {
		return fmt.Errorf("studiodb: migrations: %w", err)
	}
	provider, err := goose.NewProvider(goose.DialectSQLite3, db, migrations)
	if err != nil {
		return fmt.Errorf("studiodb: goose: %w", err)
	}
	if _, err := provider.Up(ctx); err != nil {
		return fmt.Errorf("studiodb: migrate: %w", err)
	}
	return nil
}
