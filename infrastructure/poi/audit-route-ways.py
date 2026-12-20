"""Audit routing graph classifications against the exact input OSM PBF."""
import argparse
import collections
import json
from pathlib import Path
import osmium

parser = argparse.ArgumentParser()
parser.add_argument("pbf")
parser.add_argument("route_dir")
parser.add_argument("output")
args = parser.parse_args()
routes = []
for result in json.loads((Path(args.route_dir) / "report.json").read_text())["results"]:
    if result["status"] != "passed-technical":
        continue
    route = json.loads((Path(args.route_dir) / (result["id"] + ".json")).read_text())
    sections = route["metrics"].get("routeSections", {}).get("sections")
    if sections:
        routes.append((result["id"], sections))
way_ids = {section["wayId"] for _, sections in routes for section in sections if section.get("wayId")}
tags = {}
keys = ("surface", "smoothness", "tracktype", "highway", "bicycle", "access", "cycleway", "maxspeed", "incline", "width", "bridge", "tunnel", "bicycle:conditional", "access:conditional", "oneway:bicycle")

class WayAudit(osmium.SimpleHandler):
    def way(self, way):
        if way.id in way_ids:
            tags[way.id] = {key: way.tags[key] for key in keys if key in way.tags}

WayAudit().apply_file(args.pbf)
report = []
for name, sections in routes:
    counts = collections.Counter()
    for section in sections:
        length = section["endKm"] - section["startKm"]
        counts["total_km"] += length
        raw = tags.get(section.get("wayId"))
        if raw is None:
            counts["unmatched_way_km"] += length
            continue
        counts["matched_way_km"] += length
        for key in keys:
            if raw.get(key):
                counts[key + "_tagged_km"] += length
        if not raw.get("surface") and section.get("surface"):
            counts["inferred_surface_km"] += length
    report.append({"route": name, **{k: round(v, 3) for k, v in counts.items()}})
Path(args.output).write_text(json.dumps({"ways_requested":len(way_ids), "ways_found":len(tags), "routes":report}, indent=2))
