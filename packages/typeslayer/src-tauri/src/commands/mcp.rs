/// The tools that the MCP server has, as it describes them to an agent
#[tauri::command]
pub fn get_available_mcp_tools() -> Vec<serde_json::Value> {
    crate::mcp::tool_definitions()
}
