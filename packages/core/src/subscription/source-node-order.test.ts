import { describe, expect, it } from "vitest";
import type { ParsedNode } from "../types/node";
import { mergeParsedSourceNodes, orderNodesBySources, prepareSourceParsedNodes } from "./source-node-refresh";

function node(name: string, patch: Record<string, unknown> = {}): ParsedNode {
  return {
    name,
    type: "ss",
    server: `${name.toLowerCase()}.example.com`,
    port: 8388,
    cipher: "aes-128-gcm",
    password: "secret",
    ...patch,
  } as ParsedNode;
}

function stored(name: string, sourceId: string, patch: Record<string, unknown> = {}) {
  return node(name, { _originName: name, _sourceIds: [sourceId], ...patch });
}

describe("following subscription source order", () => {
  it("follows fresh order across insertions, deletions and renames without reordering other sources", () => {
    const state = [
      stored("A2", "a", { name: "My A2", _pinned: true }),
      stored("B2", "b"),
      stored("A1", "a"),
      stored("Removed", "a"),
      stored("B1", "b"),
      node("Manual"),
    ];
    const first = mergeParsedSourceNodes(state, prepareSourceParsedNodes([
      node("New"), node("A1", { port: 8443 }), node("A2"), node("Deleted"), node("New"),
    ], {}), ["Deleted"], { sourceId: "a", sourceOrder: ["a", "b"] });

    expect(first.nodes.map((item) => item.name)).toEqual(["New", "A1", "My A2", "B2", "B1", "Manual"]);
    expect(first.nodes[1].port).toBe(8443);
    expect(first.nodes[2]).toMatchObject({ _pinned: true, _originName: "A2" });

    const second = mergeParsedSourceNodes(first.nodes, prepareSourceParsedNodes([
      node("B1"), node("B3"), node("B2"),
    ], {}), [], { sourceId: "b", sourceOrder: ["a", "b"] });
    expect(second.nodes.map((item) => item.name)).toEqual(["New", "A1", "My A2", "B1", "B3", "B2", "Manual"]);

    const third = mergeParsedSourceNodes(second.nodes, prepareSourceParsedNodes([
      node("A2"), node("A1"), node("New"),
    ], {}), [], { sourceId: "a", sourceOrder: ["a", "b"] });
    expect(third.nodes.map((item) => item.name)).toEqual(["My A2", "A1", "New", "B1", "B3", "B2", "Manual"]);
  });

  it("retains manual ordering when source ordering is disabled", () => {
    const result = mergeParsedSourceNodes(
      [stored("A2", "a"), stored("A1", "a")],
      prepareSourceParsedNodes([node("A1"), node("New"), node("A2")], {}),
      [],
      { sourceId: "a" }
    );
    expect(result.nodes.map((item) => item.name)).toEqual(["A2", "A1", "New"]);
  });

  it("keeps shared nodes in their earliest source when a later source refreshes", () => {
    const first = mergeParsedSourceNodes([
      stored("B1", "b"),
      stored("Shared", "b", { _sourceIds: ["b", "a"] }),
      stored("A1", "a"),
    ], prepareSourceParsedNodes([node("A1"), node("Shared")], {}), [], {
      sourceId: "a", sourceOrder: ["a", "b"],
    });
    const second = mergeParsedSourceNodes(first.nodes, prepareSourceParsedNodes([
      node("Shared"), node("B1"), node("B2"),
    ], {}), [], { sourceId: "b", sourceOrder: ["a", "b"] });

    expect(second.nodes.map((item) => item.name)).toEqual(["A1", "Shared", "B1", "B2"]);
    expect(second.nodes.filter((item) => item.name === "Shared")).toHaveLength(1);
  });

  it("distinguishes nodes with the same origin name by their content", () => {
    const first = stored("Same", "a", { server: "first.example.com" });
    const second = stored("Same", "a", { name: "Same (2)", server: "second.example.com" });
    const result = mergeParsedSourceNodes([first, second], prepareSourceParsedNodes([
      node("Same", { server: "second.example.com" }),
      node("Same", { server: "first.example.com" }),
    ], {}), [], { sourceId: "a", sourceOrder: ["a"] });

    expect(result.nodes.map((item) => item.server)).toEqual(["second.example.com", "first.example.com"]);
    expect(new Set(result.nodes.map((item) => item.name)).size).toBe(2);
  });

  it("groups by source list order rather than source id, with unowned nodes last", () => {
    const nodes = [node("Manual1"), stored("B2", "2"), stored("A1", "10"), stored("B1", "2"), node("Manual2")];
    const ordered = orderNodesBySources(nodes, ["10", "2"]);
    expect(ordered.map((item) => item.name)).toEqual(["A1", "B2", "B1", "Manual1", "Manual2"]);
    expect(nodes[0].name).toBe("Manual1");
  });
});
