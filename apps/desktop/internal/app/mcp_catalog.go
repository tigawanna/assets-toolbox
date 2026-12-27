package app

import (
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/templates"
)

func objectSchema(properties map[string]any, required ...string) map[string]any {
	schema := map[string]any{"type": "object", "properties": properties}
	// A nil list would be sent as "required": null, which strict clients refuse.
	if len(required) > 0 {
		schema["required"] = required
	}
	return schema
}

func strProp() map[string]any  { return map[string]any{"type": "string"} }
func boolProp() map[string]any { return map[string]any{"type": "boolean"} }
func intProp() map[string]any  { return map[string]any{"type": "integer"} }
func anyProp() map[string]any  { return map[string]any{} }
func arrayProp() map[string]any {
	return map[string]any{"type": "array", "items": map[string]any{"type": "string"}}
}

func optString(args map[string]any, key string) string {
	value, _ := args[key].(string)
	return value
}

func optInt(args map[string]any, key string) int {
	value, ok := args[key].(float64)
	if !ok {
		return 0
	}
	return int(value)
}

func optBool(args map[string]any, key string) bool {
	value, _ := args[key].(bool)
	return value
}

func (a *App) mcpCatalog() map[string]mcpToolEntry {
	entries := []mcpToolEntry{
		{
			ID: "projects.list", Summary: "List all projects with asset and document counts.",
			InputSchema: objectSchema(map[string]any{}),
			Run: func(args map[string]any) (any, error) {
				return a.projectsCall(http.MethodGet, "/api/projects", nil)
			},
		},
		{
			ID: "projects.create", Summary: "Create a project by name.", Mutating: true,
			InputSchema: objectSchema(map[string]any{"name": strProp()}, "name"),
			Run: func(args map[string]any) (any, error) {
				name, err := mcpString(args, "name")
				if err != nil {
					return nil, err
				}
				return a.projectsCall(http.MethodPost, "/api/projects", map[string]any{"name": name})
			},
		},
		{
			ID: "projects.get", Summary: "Get a project manifest.",
			InputSchema: objectSchema(map[string]any{"projectId": strProp()}, "projectId"),
			Run: func(args map[string]any) (any, error) {
				id, err := mcpString(args, "projectId")
				if err != nil {
					return nil, err
				}
				return a.projectsCall(http.MethodGet, "/api/projects/"+id, nil)
			},
		},
		{
			ID: "projects.rename", Summary: "Rename a project.", Mutating: true,
			InputSchema: objectSchema(map[string]any{"projectId": strProp(), "name": strProp()}, "projectId", "name"),
			Run: func(args map[string]any) (any, error) {
				id, err := mcpString(args, "projectId")
				if err != nil {
					return nil, err
				}
				name, err := mcpString(args, "name")
				if err != nil {
					return nil, err
				}
				return a.projectsCall(http.MethodPatch, "/api/projects/"+id, map[string]any{"name": name})
			},
		},
		{
			ID: "projects.delete", Summary: "Delete a project and all of its documents and assets.", Mutating: true,
			InputSchema: objectSchema(map[string]any{"projectId": strProp()}, "projectId"),
			Run: func(args map[string]any) (any, error) {
				id, err := mcpString(args, "projectId")
				if err != nil {
					return nil, err
				}
				return a.projectsCall(http.MethodDelete, "/api/projects/"+id, nil)
			},
		},
		{
			ID: "documents.get", Summary: "Read a tool document from a project (compose, brand, expo, web-store, studio, sound, inspect).",
			InputSchema: objectSchema(map[string]any{"projectId": strProp(), "tool": strProp()}, "projectId", "tool"),
			Run: func(args map[string]any) (any, error) {
				id, err := mcpString(args, "projectId")
				if err != nil {
					return nil, err
				}
				tool, err := mcpString(args, "tool")
				if err != nil {
					return nil, err
				}
				return a.projectsCall(http.MethodGet, "/api/projects/"+id+"/documents/"+tool, nil)
			},
		},
		{
			ID: "documents.put", Summary: "Replace a whole tool document. Prefer documents.patch, which keeps the fields you leave out.", Mutating: true,
			InputSchema: objectSchema(map[string]any{"projectId": strProp(), "tool": strProp(), "data": anyProp()}, "projectId", "tool", "data"),
			Run: func(args map[string]any) (any, error) {
				id, err := mcpString(args, "projectId")
				if err != nil {
					return nil, err
				}
				tool, err := mcpString(args, "tool")
				if err != nil {
					return nil, err
				}
				data, ok := args["data"]
				if !ok {
					return nil, fmt.Errorf("data is required")
				}
				if tool == "compose" {
					fields, _ := data.(map[string]any)
					if svg := optString(fields, "svg"); svg != "" {
						if _, err := composeMarkup(svg, "Artwork"); err != nil {
							return nil, err
						}
					}
				}
				a.showPageBeforeEdit(id, tool)
				return a.projectsCall(http.MethodPut, "/api/projects/"+id+"/documents/"+tool, map[string]any{"data": data})
			},
		},
		{
			ID: "assets.list", Summary: "List assets stored in a project.",
			InputSchema: objectSchema(map[string]any{"projectId": strProp()}, "projectId"),
			Run: func(args map[string]any) (any, error) {
				id, err := mcpString(args, "projectId")
				if err != nil {
					return nil, err
				}
				return a.projectsCall(http.MethodGet, "/api/projects/"+id+"/assets", nil)
			},
		},
		{
			ID: "assets.add", Summary: "Add a base64 image or file to a project's shared library.", Mutating: true,
			InputSchema: objectSchema(map[string]any{
				"projectId": strProp(), "name": strProp(), "mime": strProp(), "base64": strProp(),
			}, "projectId", "name", "mime", "base64"),
			Run: func(args map[string]any) (any, error) {
				id, err := mcpString(args, "projectId")
				if err != nil {
					return nil, err
				}
				name, err := mcpString(args, "name")
				if err != nil {
					return nil, err
				}
				mime, err := mcpString(args, "mime")
				if err != nil {
					return nil, err
				}
				if _, err := mcpBase64(args, "base64"); err != nil {
					return nil, err
				}
				return a.projectsCall(http.MethodPost, "/api/projects/"+id+"/assets", map[string]any{
					"name": name, "mime": mime, "base64": args["base64"],
				})
			},
		},
		{
			ID: "files.roots", Summary: "List folders available for image import: the active project, Pictures and Downloads.",
			InputSchema: objectSchema(map[string]any{}),
			Run: func(args map[string]any) (any, error) {
				return map[string]any{"roots": a.fileRoots()}, nil
			},
		},
		{
			ID: "files.list", Summary: "List folders and images in an allowed folder. Defaults to Pictures.",
			InputSchema: objectSchema(map[string]any{"root": strProp(), "path": strProp()}),
			Run: func(args map[string]any) (any, error) {
				root := optString(args, "root")
				if root == "" {
					root = "pictures"
				}
				path, entries, err := a.listPickerFiles(root, optString(args, "path"))
				if err != nil {
					return nil, err
				}
				return map[string]any{"root": root, "path": path, "entries": entries}, nil
			},
		},
		{
			ID: "files.read", Summary: "Read a listed image as a base64 data URL so it can be added to a project.",
			InputSchema: objectSchema(map[string]any{"root": strProp(), "path": strProp()}, "path"),
			Run: func(args map[string]any) (any, error) {
				root := optString(args, "root")
				if root == "" {
					root = "pictures"
				}
				return a.readPickerFile(root, optString(args, "path"), false)
			},
		},
		{
			ID: "assets.blob", Summary: "Get an asset's bytes as base64.",
			InputSchema: objectSchema(map[string]any{"projectId": strProp(), "assetId": strProp()}, "projectId", "assetId"),
			Run: func(args map[string]any) (any, error) {
				id, err := mcpString(args, "projectId")
				if err != nil {
					return nil, err
				}
				assetID, err := mcpString(args, "assetId")
				if err != nil {
					return nil, err
				}
				return a.projectsCall(http.MethodGet, "/api/projects/"+id+"/assets/"+assetID+"/blob", nil)
			},
		},
		{
			ID: "assets.move", Summary: "Copy or move assets to another project, including derived outputs.", Mutating: true,
			InputSchema: objectSchema(map[string]any{
				"projectId": strProp(), "assetIds": arrayProp(), "targetProjectId": strProp(),
				"mode": strProp(), "includeDerived": boolProp(),
			}, "projectId", "assetIds", "targetProjectId", "mode"),
			Run: func(args map[string]any) (any, error) {
				id, err := mcpString(args, "projectId")
				if err != nil {
					return nil, err
				}
				target, err := mcpString(args, "targetProjectId")
				if err != nil {
					return nil, err
				}
				return a.projectsCall(http.MethodPost, "/api/projects/"+id+"/assets/move", map[string]any{
					"assetIds": args["assetIds"], "targetProjectId": target,
					"mode": args["mode"], "includeDerived": optBool(args, "includeDerived"),
				})
			},
		},
		{
			ID: "assets.delete", Summary: "Delete an asset from a project.", Mutating: true,
			InputSchema: objectSchema(map[string]any{"projectId": strProp(), "assetId": strProp()}, "projectId", "assetId"),
			Run: func(args map[string]any) (any, error) {
				id, err := mcpString(args, "projectId")
				if err != nil {
					return nil, err
				}
				assetID, err := mcpString(args, "assetId")
				if err != nil {
					return nil, err
				}
				return a.projectsCall(http.MethodDelete, "/api/projects/"+id+"/assets/"+assetID, nil)
			},
		},
		{
			ID: "jobs.artifact", Summary: "Read a generated artifact as base64.",
			InputSchema: objectSchema(map[string]any{"jobId": strProp(), "name": strProp()}, "jobId", "name"),
			Run: func(args map[string]any) (any, error) {
				jobID, err := mcpString(args, "jobId")
				if err != nil {
					return nil, err
				}
				name, err := mcpString(args, "name")
				if err != nil {
					return nil, err
				}
				encoded, err := a.GetAssetArtifact(jobID, name)
				if err != nil {
					return nil, err
				}
				return map[string]any{"name": name, "base64": encoded}, nil
			},
		},
		{
			ID: "jobs.cancel", Summary: "Cancel a running generation job.", Mutating: true,
			InputSchema: objectSchema(map[string]any{"jobId": strProp()}, "jobId"),
			Run: func(args map[string]any) (any, error) {
				jobID, err := mcpString(args, "jobId")
				if err != nil {
					return nil, err
				}
				return map[string]any{"cancelled": a.CancelAssetGeneration(jobID)}, nil
			},
		},
		{
			ID: "jobs.discard", Summary: "Discard a job and delete its staging directory.", Mutating: true,
			InputSchema: objectSchema(map[string]any{"jobId": strProp()}, "jobId"),
			Run: func(args map[string]any) (any, error) {
				jobID, err := mcpString(args, "jobId")
				if err != nil {
					return nil, err
				}
				a.DiscardAssetJob(jobID)
				return map[string]any{"ok": true}, nil
			},
		},
		{
			ID: "studio.list_boards", Summary: "List Studio boards from the active project's SQLite store.",
			InputSchema: objectSchema(map[string]any{}),
			Run: func(args map[string]any) (any, error) {
				projectID := a.projects.ActiveProjectID()
				if projectID == "" {
					return map[string]any{"boards": []any{}}, nil
				}
				result, err := a.projectsCall(http.MethodGet, "/api/projects/"+projectID+"/studio", nil)
				if err != nil {
					return nil, err
				}
				payload, _ := result.(map[string]any)
				state, _ := payload["state"].(map[string]any)
				if state == nil {
					return map[string]any{"boards": []any{}}, nil
				}
				return map[string]any{"boards": []any{state["board"]}}, nil
			},
		},
		{
			ID: "studio.get_board", Summary: "Read a Studio board snapshot (layers, scene strips, assets).",
			InputSchema: objectSchema(map[string]any{"projectId": strProp()}, "projectId"),
			Run: func(args map[string]any) (any, error) {
				projectID, err := mcpString(args, "projectId")
				if err != nil {
					return nil, err
				}
				result, err := a.projectsCall(http.MethodGet, "/api/projects/"+projectID+"/studio", nil)
				if err != nil {
					return nil, err
				}
				payload, _ := result.(map[string]any)
				return map[string]any{"snapshot": payload["state"]}, nil
			},
		},
		{
			ID: "studio.put_board", Summary: "Replace a Studio board with a snapshot.", Mutating: true,
			InputSchema: objectSchema(map[string]any{"projectId": strProp(), "snapshot": anyProp()}, "projectId", "snapshot"),
			Run: func(args map[string]any) (any, error) {
				projectID, err := mcpString(args, "projectId")
				if err != nil {
					return nil, err
				}
				snapshot, ok := args["snapshot"]
				if !ok {
					return nil, fmt.Errorf("snapshot is required")
				}
				a.showPageBeforeEdit(projectID, "studio")
				if _, err := a.projectsCall(http.MethodPut,
					"/api/projects/"+projectID+"/studio/state",
					map[string]any{"state": snapshot}); err != nil {
					return nil, err
				}
				return map[string]any{"snapshot": snapshot}, nil
			},
		},
		{
			ID: "templates.list", Summary: "List global templates, shared by every project.",
			InputSchema: objectSchema(map[string]any{"tool": strProp()}, "tool"),
			Run: func(args map[string]any) (any, error) {
				tool, err := mcpString(args, "tool")
				if err != nil {
					return nil, err
				}
				templates, err := a.templates.List(tool)
				if err != nil {
					return nil, err
				}
				return map[string]any{"templates": templates}, nil
			},
		},
		{
			ID: "templates.save", Summary: "Save a template using the editor's own representation.", Mutating: true,
			InputSchema: objectSchema(map[string]any{
				"tool": strProp(), "name": strProp(), "description": strProp(), "data": anyProp(),
			}, "tool", "name", "data"),
			Run: func(args map[string]any) (any, error) {
				tool, err := mcpString(args, "tool")
				if err != nil {
					return nil, err
				}
				name, err := mcpString(args, "name")
				if err != nil {
					return nil, err
				}
				data, ok := args["data"]
				if !ok {
					return nil, fmt.Errorf("data is required")
				}
				encoded, err := json.Marshal(data)
				if err != nil {
					return nil, err
				}
				record, err := a.templates.Save(templates.Input{
					Tool: tool, Name: name, Description: optString(args, "description"), Data: encoded,
				})
				if err != nil {
					return nil, err
				}
				return map[string]any{"template": record}, nil
			},
		},
		{
			ID: "templates.apply", Summary: "Apply a global template to a project's social card (tool brand) or Studio board (tool studio).", Mutating: true,
			InputSchema: objectSchema(map[string]any{
				"tool": strProp(), "templateId": strProp(), "projectId": strProp(),
			}, "tool", "templateId", "projectId"),
			Run: func(args map[string]any) (any, error) {
				tool, err := mcpString(args, "tool")
				if err != nil {
					return nil, err
				}
				templateID, err := mcpString(args, "templateId")
				if err != nil {
					return nil, err
				}
				projectID, err := mcpString(args, "projectId")
				if err != nil {
					return nil, err
				}
				template, err := a.templates.Get(templateID)
				if err != nil {
					return nil, err
				}
				if template.Tool != tool {
					return nil, fmt.Errorf("template %s is not a %s template", templateID, tool)
				}
				if tool == "studio" {
					a.showPageBeforeEdit(projectID, "studio")
					if _, err := a.projectsCall(http.MethodPut,
						"/api/projects/"+projectID+"/studio/state",
						map[string]any{"state": template.Data}); err != nil {
						return nil, err
					}
					return map[string]any{"snapshot": template.Data}, nil
				}
				var draft struct {
					Layers []any   `json:"layers"`
					Width  float64 `json:"width"`
					Height float64 `json:"height"`
				}
				if err := json.Unmarshal(template.Data, &draft); err != nil || len(draft.Layers) == 0 {
					return nil, fmt.Errorf("template %s has no layers", templateID)
				}
				a.showPageBeforeEdit(projectID, "og")
				data, err := a.changeDocument(projectID, "brand", func(data map[string]any) error {
					if draft.Width > 0 && draft.Height > 0 {
						data["ogWidth"], data["ogHeight"] = draft.Width, draft.Height
					}
					setOGDraft(data, draft.Layers)
					return nil
				})
				if err != nil {
					return nil, err
				}
				return describeOGCard(data), nil
			},
		},
		{
			ID: "templates.delete", Summary: "Delete a global template.", Mutating: true,
			InputSchema: objectSchema(map[string]any{"id": strProp()}, "id"),
			Run: func(args map[string]any) (any, error) {
				id, err := mcpString(args, "id")
				if err != nil {
					return nil, err
				}
				if err := a.templates.Delete(id); err != nil {
					return nil, err
				}
				return map[string]any{"ok": true, "deleted": id}, nil
			},
		},
		{
			ID: "sound.favorites.set", Summary: "Write the favorites list into a project's sound document.", Mutating: true,
			InputSchema: objectSchema(map[string]any{"projectId": strProp(), "favorites": arrayProp()}, "projectId", "favorites"),
			Run: func(args map[string]any) (any, error) {
				projectID, err := mcpString(args, "projectId")
				if err != nil {
					return nil, err
				}
				favorites, ok := args["favorites"].([]any)
				if !ok {
					return nil, fmt.Errorf("favorites must be an array of sound names")
				}
				a.showPageBeforeEdit(projectID, "sound")
				data, err := a.changeDocument(projectID, "sound", func(data map[string]any) error {
					data["favorites"] = favorites
					return nil
				})
				if err != nil {
					return nil, err
				}
				return map[string]any{"data": data}, nil
			},
		},
	}

	entries = append(entries, a.pageTools()...)
	entries = append(entries, a.generatorTools()...)

	catalog := make(map[string]mcpToolEntry, len(entries))
	for _, entry := range entries {
		catalog[entry.ID] = entry
	}
	return catalog
}
