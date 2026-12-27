package app

import (
	"encoding/json"
	"strings"
)

// How an agent decides between working in front of the user and just producing
// the files. The user can say it in their own words, or pick one of the prompts
// below, which clients offer as commands (/mcp__assets-toolbox-live__watch).

const quietHelp = "True when the user only wants the result: no page opens and nothing is animated."

const headlessMCPInstructions = `This server edits the saved files of Assets Toolbox and works with the app closed. If the app is open, it shows a changed page first, so the user can follow along; pass quiet: true to leave their window alone.
If the user wants to watch or work together on screenshots and the assets-toolbox-live server is connected, use its studio_* tools instead: each edit appears on their board as it is made.`

type livePrompt struct {
	name, title, description, text string
}

var livePrompts = []livePrompt{
	{"watch", "Design together", "The agent works on your board while you watch and step in",
		`Work with me live in Assets Toolbox. I am watching the board.
- Make visible edits in small steps, and do not pass quiet.
- Say in a few words what you are about to do before each part.
- I may change things while you work. Look again when an edit is refused, keep what I did and build on it.
- Check the result with studio_picture, then call studio_finish and ask what I want changed. Do not export until I say it is good.`},
	{"quiet", "Just make the files", "The agent works in the background and gives you finished files",
		`Make this in Assets Toolbox without me. I only want the finished files.
- Pass quiet: true on every edit, so my window is left alone.
- Make the design decisions yourself. Check every slice with studio_picture and fix what is clipped, overlapping or hard to read.
- Export the files with studio_export, call studio_finish, and tell me the folder.`},
}

func livePromptList() []any {
	list := []any{}
	for _, prompt := range livePrompts {
		list = append(list, map[string]any{
			"name": prompt.name, "title": prompt.title, "description": prompt.description,
			"arguments": []any{map[string]any{
				"name": "task", "description": "What to make or change", "required": false,
			}},
		})
	}
	return list
}

func getLivePrompt(params json.RawMessage, live bool) (any, *mcpError) {
	var asked struct {
		Name string            `json:"name"`
		Args map[string]string `json:"arguments"`
	}
	if err := json.Unmarshal(params, &asked); err != nil {
		return nil, &mcpError{Code: -32602, Message: "Invalid prompts/get params"}
	}
	for _, prompt := range livePrompts {
		if !live || prompt.name != asked.Name {
			continue
		}
		text := prompt.text
		if task := strings.TrimSpace(asked.Args["task"]); task != "" {
			text += "\n\nThe task: " + task
		}
		return map[string]any{
			"description": prompt.description,
			"messages": []any{map[string]any{
				"role": "user", "content": map[string]any{"type": "text", "text": text},
			}},
		}, nil
	}
	return nil, &mcpError{Code: -32602, Message: "Unknown prompt: " + asked.Name}
}
