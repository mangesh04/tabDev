import { test } from "node:test";
import assert from "node:assert/strict";
import { buildWidgetPrompt, extractWidgetScript } from "../src/components/widgetConversation.js";

function context(input) {
  return JSON.parse(buildWidgetPrompt(input).split("\n").at(-1));
}

test("follow-ups include the latest complete source, including manual changes", () => {
  const script = 'const label = "Manually edited";\n' + "x".repeat(20000);
  const data = context({ script, history: ["Add a timer"], request: "Make it blue" });
  assert.equal(data.currentSource, script);
  assert.deepEqual(data.recentRequests, ["Add a timer"]);
  assert.equal(data.latestRequest, "Make it blue");
});

test("history retains at most four recent requests in chronological order", () => {
  const data = context({ script: "code", history: ["1", "2", "3", "4", "5", "6"], request: "7" });
  assert.deepEqual(data.recentRequests, ["3", "4", "5", "6"]);
});

test("history budget never truncates the latest request or source", () => {
  const request = "r".repeat(5000);
  const data = context({ script: "code", history: ["a".repeat(3000), "b".repeat(2000)], request });
  assert.deepEqual(data.recentRequests, ["b".repeat(2000)]);
  assert.equal(data.latestRequest, request);
  assert.equal(data.currentSource, "code");
  assert.deepEqual(context({ script: "code", history: ["h".repeat(4001)], request }).recentRequests, []);
});

test("new or cleared conversations work without prior history", () => {
  assert.deepEqual(context({ script: "", history: [], request: "Build a clock" }), {
    recentRequests: [], currentSource: "", latestRequest: "Build a clock",
  });
});

test("extracts marker, plain and fenced provider output", () => {
  assert.equal(extractWidgetScript("prefix\n//start\nconst x = 1;\n//end\nsuffix"), "const x = 1;");
  assert.equal(extractWidgetScript("const x = 1;"), "const x = 1;");
  assert.equal(extractWidgetScript("```javascript\nconst x = 1;\n```"), "const x = 1;");
  assert.equal(extractWidgetScript("```js\n//start\nconst x = 1;\n//end\n```"), "const x = 1;");
});

test("empty responses fail instead of replacing a draft with empty code", () => {
  for (const raw of [undefined, null, "", "  ", "//start\n//end", "```js\n```"] ) {
    assert.throws(() => extractWidgetScript(raw), /draft has been kept/);
  }
});
