import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const db = new DatabaseSync(process.argv[2], { readOnly: true });
try {
  const fixtures = JSON.parse(readFileSync(process.argv[3], "utf8").replace(/^\uFEFF/u, ""));
  const sessions = db.prepare("SELECT id, title FROM sessions ORDER BY started_at, id").all();
  const messages = db.prepare("SELECT session_id, role, content FROM messages ORDER BY id").all();
  const fixtureRowsExact = fixtures.every(({ id, title, marker }) =>
    sessions.some(session => session.id === id && session.title === title) &&
    messages.some(message => message.session_id === id && message.role === "assistant" && message.content === marker));
  console.log(JSON.stringify({
    sessions: sessions.length,
    messages: messages.length,
    controlMostRecent: sessions.at(-1)?.id === fixtures[1].id,
    fixtureRowsExact,
  }));
} finally {
  db.close();
}
