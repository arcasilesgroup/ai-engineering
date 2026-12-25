{
  "version": 1,
  "failClosed": false,
  "hooks": {
    "preToolUse": [
      {
        "type": "command",
        "command": "ai-eng chain PreToolUse --surface cursor",
        "timeout": 10,
        "comment": "ai-eng guards. The answer is JSON on stdout with exit 0: a non-zero exit is a hook ERROR to Cursor, not a denial."
      }
    ],
    "stop": [
      {
        "type": "command",
        "command": "ai-eng chain Stop --surface cursor",
        "timeout": 30,
        "comment": "Cursor sends followup_message as the next user message, so the agent fixes the failed check."
      }
    ],
    "postToolUse": [
      {
        "type": "command",
        "command": "ai-eng chain PostToolUse --surface cursor",
        "timeout": 10
      }
    ]
  }
}
