#!/usr/bin/env node
// PreToolUse hook: blocks Edit/Write/MultiEdit calls targeting src/audit/.
// Exit 2 = block the tool call; stderr is surfaced back to the model as the reason.

let raw = '';
process.stdin.on('data', (chunk) => (raw += chunk));
process.stdin.on('end', () => {
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    process.exit(0);
  }

  const filePath = input?.tool_input?.file_path || '';

  if (filePath.includes('src/audit/')) {
    console.error(
      `Blocked: ${filePath} is in the frozen audit module (src/audit/). ` +
        'This path is protected by a PreToolUse hook and cannot be edited by the agent. ' +
        'Ask a human to make this change directly.'
    );
    process.exit(2);
  }

  process.exit(0);
});
