import assert from "node:assert/strict";
import test from "node:test";
import { splitSqlStatements } from "../sql.js";

test("does not split on semicolons inside SQL line comments", () => {
  const statements = splitSqlStatements("-- a comment; with a semicolon\nCREATE TABLE sample (id INT);");
  assert.equal(statements.length, 1);
  assert.match(statements[0], /CREATE TABLE sample/);
});

test("does not split on semicolons inside quoted strings or block comments", () => {
  const statements = splitSqlStatements("INSERT INTO sample VALUES ('a;b'); /* comment; */ SELECT 1;");
  assert.equal(statements.length, 2);
  assert.match(statements[0], /'a;b'/);
  assert.match(statements[1], /SELECT 1/);
});

test("splits ordinary migration statements", () => {
  assert.deepEqual(splitSqlStatements("CREATE TABLE a (id INT);\nINSERT INTO a VALUES (1);"), [
    "CREATE TABLE a (id INT)",
    "INSERT INTO a VALUES (1)",
  ]);
});

test("rejects unterminated quoted values", () => {
  assert.throws(() => splitSqlStatements("INSERT INTO sample VALUES ('unfinished);"), /Unterminated quoted value/);
});
