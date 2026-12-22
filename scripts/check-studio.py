"""Compare Studio v1 routes in server.py, the API guide and OpenAPI without sending a request.

Usage: python scripts/check-studio.py ../qizhi_agentsmaker
"""
import argparse
import ast
import json
import re
from pathlib import Path


SITE = Path(__file__).resolve().parents[1]


def check(condition, message):
    if not condition:
        raise SystemExit(message)


def normalize(path):
    return re.sub(r"\{[^}]+\}", "{}", path.split("?")[0])


def source_routes(path):
    source = path.read_text(encoding="utf-8")
    handler = next(node for node in ast.parse(source).body
                   if isinstance(node, ast.ClassDef) and node.name == "Handler")
    dispatch = next(node for node in handler.body
                    if isinstance(node, ast.FunctionDef) and node.name == "dispatch")
    routes = set()
    # Static dispatch cases, including the task/stop alternation.
    for node in ast.walk(dispatch):
        if not isinstance(node, ast.MatchSequence) or len(node.patterns) != 2:
            continue
        method, parts = node.patterns
        if not isinstance(method, ast.MatchValue) or not isinstance(parts, ast.MatchSequence):
            continue
        segments = [ast.literal_eval(p.value) if isinstance(p, ast.MatchValue) else "{}"
                    for p in parts.patterns]
        routes.add((ast.literal_eval(method.value), "/" + "/".join(segments)))
    # Health, contract and streamed uploads are dispatched before parsing JSON.
    for node in dispatch.body:
        if not isinstance(node, ast.If):
            continue
        comparisons = {part.left.id: part.comparators[0] for part in ast.walk(node.test)
                       if isinstance(part, ast.Compare) and isinstance(part.left, ast.Name)}
        if "method" not in comparisons:
            continue
        method = ast.literal_eval(comparisons["method"])
        if "parts" in comparisons:
            routes.add((method, "/" + "/".join(ast.literal_eval(comparisons["parts"]))))
        elif "endpoint" in comparisons:
            for endpoint in ast.literal_eval(comparisons["endpoint"]):
                routes.add((method, "/agents/{}/" + endpoint))
    check('"/v1/assembly/"' in source and '"Bearer "' in source,
          "Studio changed its URL prefix or authorization")
    return routes


def check_references(doc, value):
    if isinstance(value, dict):
        if "$ref" in value:
            ref = value["$ref"]
            check(ref.startswith("#/"), f"Unresolved non-local reference {ref}")
            target = doc
            for part in ref[2:].split("/"):
                check(part in target, f"Bad reference {ref}")
                target = target[part]
        for child in value.values():
            check_references(doc, child)
    elif isinstance(value, list):
        for child in value:
            check_references(doc, child)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, nargs="?", default=SITE.parent / "qizhi_agentsmaker")
    args = parser.parse_args()
    routes = source_routes(args.source / "server.py")
    spec = json.loads((SITE / "public/openapi/studio.json").read_text(encoding="utf-8"))
    check(spec["servers"][0]["url"].endswith("/v1/assembly"), "Incorrect API base path")
    check(spec["security"] == [{"StudioBearer": []}], "Missing default Studio authorization")
    check_references(spec, spec)
    operation_ids = set()
    documented = set()
    for path, methods in spec["paths"].items():
        for method, op in methods.items():
            operation_id = op["operationId"]
            check(operation_id not in operation_ids, f"Duplicate operation ID {operation_id}")
            operation_ids.add(operation_id)
            params = {param["name"] for param in op.get("parameters", [])
                      if param["in"] == "path" and param.get("required")}
            check(set(re.findall(r"\{([^}]+)\}", path)) == params, f"Parameter mismatch {path}")
            documented.add((method.upper(), normalize(path)))
    check(routes == documented, f"Source vs OpenAPI: {routes ^ documented}")
    text = (SITE / "content/studio/api.md").read_text(encoding="utf-8")
    guide = {(method, normalize(path)) for method, path in
             re.findall(r"^\| `(GET|PATCH|POST|DELETE) (/[^ ]+?)` \|", text, re.M)}
    check(routes == guide, f"Source vs Markdown: {routes ^ guide}")
    for block in re.findall(r"^```json\n(.*?)^```$", text, re.S | re.M):
        json.loads(block)
    print(f"Studio v1: {len(routes)} routes match source, Markdown and OpenAPI")


if __name__ == "__main__":
    main()
