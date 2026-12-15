package projects

import (
	"errors"
	"net/http"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/httpx"
)

// JSON response and request helpers shared by the projects handlers.

// ---------- HTTP helpers ----------

func writeProjectsStoreError(w http.ResponseWriter, err error) {
	if errors.Is(err, errProjectNotFound) || errors.Is(err, errAssetNotFound) {
		httpx.WriteError(w, http.StatusNotFound, err.Error())
		return
	}
	httpx.WriteError(w, http.StatusInternalServerError, err.Error())
}
