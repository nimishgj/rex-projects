-- Written by `rp install` from rex-projects/lua/rex-projects.lua. Edits here are lost on the next install.
local NODE, RP, REX = "@NODE@", "@RP@", "@REX@"
local HOME = os.getenv("HOME")

local function rp(...)
  local r, err = rex.exec({ NODE, RP, ... }, { env = { RP_REX = REX, RP_NODE = NODE }, timeout = 30 })
  if r == nil then error(err, 0) end
  if not r.ok then error((r.stderr:gsub("^rp: ", ""):gsub("%s+$", "")), 0) end
  return rex.json.decode(r.stdout)
end

local function short(path)
  if path:sub(1, #HOME + 1) == HOME .. "/" then return "~" .. path:sub(#HOME + 1) end
  return path
end

local function go(place)
  rex.client.queue("session.select", { session_id = place.session_id, window_id = place.window_id })
end

rex.action{
  name = "rp_new",
  title = "New Agent…",
  keywords = "claude pi agent session project start",
  run = function(ctx)
    local menu = rp("menu", "--session", ctx.session_id or "")
    local project = menu.project
    if project == nil then
      local items, by_name = {}, {}
      for _, p in ipairs(menu.projects) do
        by_name[p.name] = p
        items[#items + 1] = { id = p.name, subtitle = short(p.folder), icon = "folder" }
      end
      if #items == 0 then error("No projects yet. Run rp first.", 0) end
      local name = rex.ui.pick{ title = "Project for the new agent", placeholder = "Filter projects", items = items }
      if name == nil then return end
      project = by_name[name]
    end

    local label = { claude = "Claude", pi = "pi" }
    local order = project.agent == "pi" and { "pi", "claude" } or { "claude", "pi" }
    local items = {}
    for _, a in ipairs(order) do
      items[#items + 1] = { id = a, title = label[a] .. " in " .. project.name, subtitle = short(project.folder), icon = "terminal" }
    end
    for _, a in ipairs(order) do
      items[#items + 1] = { id = a .. " other", title = label[a] .. " in another folder…", icon = "folder" }
    end
    local choice = rex.ui.pick{ title = "New agent in " .. project.name, items = items }
    if choice == nil then return end

    local agent, other = choice:match("^(%a+)( ?.*)$")
    local dir = project.folder
    if other ~= "" then
      dir = rex.ui.input{ title = "Folder for " .. label[agent], value = short(project.folder), confirm = "Start " .. label[agent] }
      if dir == nil or dir == "" then return end
    end
    go(rp("new", agent, "--project", project.name, "--dir", dir, "--json"))
  end,
}

rex.action{
  name = "rp_open",
  title = "Open Claude or pi Session…",
  keywords = "resume history old conversation agent",
  run = function()
    local key = rex.ui.pick{ title = "Open a session", placeholder = "Filter by title or folder", items = rp("list", "--json") }
    if key ~= nil then go(rp("show", key, "--json")) end
  end,
}

rex.bind("ctrl+cmd+n", "rp_new")
