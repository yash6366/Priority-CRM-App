import test from "node:test";
import assert from "node:assert/strict";
import { splitSqlStatements } from "../server/storage.mjs";

test("migration splitter preserves semicolons in strings, comments and dollar-quoted functions",()=>{
  const sql=`CREATE TABLE a(v text);
-- ; ignored
CREATE FUNCTION f() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.v := ';'; RETURN NEW; END; $$;
CREATE TABLE b(v text DEFAULT 'a;b');`;
  const parts=splitSqlStatements(sql);
  assert.equal(parts.length,3);
  assert.match(parts[1],/RETURN NEW; END;/);
  assert.match(parts[2],/DEFAULT 'a;b'/);
});

test("migration splitter rejects an unterminated SQL body",()=>{
  assert.throws(()=>splitSqlStatements("CREATE FUNCTION f() RETURNS void AS $$ BEGIN;"),/Unterminated/);
});
