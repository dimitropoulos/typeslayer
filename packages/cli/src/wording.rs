use regex::{Captures, Regex};
use std::sync::OnceLock;

const MCP_SERVER: &str = "You use it through the tools of its MCP server. If you don't have those tools, tell the user how to add it: the command is `npx -y typeslayer mcp`, or `pnpm dlx typeslayer mcp` if the project only allows pnpm.";
const COMMAND_LINE: &str =
    "`benchmark` is the command to start with, and the others are about the last benchmark.";

/// The reports are made for the MCP server, so they say which tool to call with which parameters. Here those are commands and
/// options with the same names.
pub fn for_command_line(text: &str) -> String {
    static TOPIC: OnceLock<Regex> = OnceLock::new();
    let topic = TOPIC.get_or_init(|| {
        Regex::new(r#"`guide` with (?:the topic `(\w+)`|`topic: "(\w+)"`)"#).unwrap()
    });
    static PARAMETER: OnceLock<Regex> = OnceLock::new();
    let parameter = PARAMETER.get_or_init(|| {
        Regex::new(
            r"`(new_baseline|with_own_version|measure|own_code_only|limit|offset|attach_bug_report|type_id|did_not_work)(?:: ([^`]+))?`",
        )
        .unwrap()
    });
    static CALL: OnceLock<Regex> = OnceLock::new();
    let call = CALL.get_or_init(|| {
        Regex::new(
            r"\b([Cc])all (`(?:benchmark|inspect|findings|treemap|files|checkers|query|guide|find-projects|open|bug-report|feedback)`)",
        )
        .unwrap()
    });

    let text = text
        .replace(MCP_SERVER, COMMAND_LINE)
        .replace(
            "The description of the tool has all",
            "`query --help` has all",
        )
        .replace(
            "Ask the user to close it, and then try again",
            "Close it and try again",
        );
    let text = topic.replace_all(&text, |captures: &Captures| {
        let topic = captures
            .get(1)
            .or(captures.get(2))
            .map_or("", |m| m.as_str());
        format!("`guide {topic}`")
    });
    // a table of `query` has a column with the name of a parameter
    const COLUMN: &str = "compared), `type_id`";
    let text = text.replace(COLUMN, "compared), `type\u{200b}_id`");
    let text = parameter.replace_all(&text, |captures: &Captures| {
        let name = captures[1].replace('_', "-");
        match captures.get(2).map(|value| value.as_str()) {
            None | Some("true") => format!("`--{name}`"),
            Some(value) => format!("`--{name} {value}`"),
        }
    });
    let text = text
        .replace('\u{200b}', "")
        .replace("`find_projects`", "`find-projects`")
        .replace("`open_in_app`", "`open`")
        .replace("`bug_report`", "`bug-report`");
    call.replace_all(&text, |captures: &Captures| {
        let run = if &captures[1] == "C" { "Run" } else { "run" };
        format!("{run} {}", &captures[2])
    })
    .into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use typeslayer_core::mcp::guides::Topic;

    #[test]
    fn talks_about_commands_and_options() {
        for (tool, command) in [
            (
                "Call `benchmark` again with `new_baseline: true`, and",
                "Run `benchmark` again with `--new-baseline`, and",
            ),
            (
                "It's open. Ask the user to close it, and then try again.",
                "It's open. Close it and try again.",
            ),
            (
                "use `find_projects` with `measure: true` to see",
                "use `find-projects` with `--measure` to see",
            ),
            ("use `offset: 25` for", "use `--offset 25` for"),
            (
                "Leave out `own_code_only` to",
                "Leave out `--own-code-only` to",
            ),
            ("`guide` with the topic `fixes` has", "`guide fixes` has"),
            (
                "[fixes] (`guide` with `topic: \"fixes\"`)",
                "[fixes] (`guide fixes`)",
            ),
            (
                "`types: string` and `limits`",
                "`types: string` and `limits`",
            ),
        ] {
            assert_eq!(for_command_line(tool), command);
        }
    }

    #[test]
    fn leaves_nothing_of_the_tools_in_the_guides() {
        let tools = Regex::new(
            r"`(?:find_projects|open_in_app|bug_report|\w+: true|topic: [^`]+)`|[Cc]all `(?:benchmark|inspect|query)`|MCP server|description of the tool",
        )
        .unwrap();
        for topic in [
            Topic::Overview,
            Topic::Fixes,
            Topic::Types,
            Topic::Trace,
            Topic::Queries,
        ] {
            let text = for_command_line(&topic.text());
            let left: Vec<&str> = tools.find_iter(&text).map(|found| found.as_str()).collect();
            assert!(left.is_empty(), "{topic:?} has {left:?}");
        }
    }
}
