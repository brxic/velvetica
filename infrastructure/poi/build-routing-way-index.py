"""Build the optional, read-only routing attribute index from the router's OSM snapshot."""
import argparse
import json
import os
from pathlib import Path
import sqlite3
import osmium

parser = argparse.ArgumentParser()
parser.add_argument("pbf")
parser.add_argument("output")
parser.add_argument("graph_version")
args = parser.parse_args()
output = Path(args.output)
temporary = output.with_suffix(".building.sqlite")
if temporary.exists():
    raise RuntimeError(f"Remove incomplete build manually: {temporary}")
db = sqlite3.connect(temporary)
db.execute("CREATE TABLE metadata (graph_version TEXT NOT NULL)")
db.execute("INSERT INTO metadata VALUES (?)", (args.graph_version,))
db.execute("CREATE TABLE ways (id INTEGER PRIMARY KEY, tags TEXT NOT NULL)")
keys = ("surface", "smoothness", "tracktype", "highway", "bicycle", "access", "cycleway", "maxspeed", "incline", "width", "bridge", "tunnel", "bicycle:conditional", "access:conditional", "oneway:bicycle", "mtb:scale", "mtb:scale:uphill", "mtb:scale:imba", "sac_scale", "trail_visibility", "class:bicycle:mtb", "bicycle:forward", "bicycle:backward", "oneway", "ford", "barrier")
batch = []

class WayIndex(osmium.SimpleHandler):
    def way(self, way):
        if not (way.tags.get("highway") or way.tags.get("route") == "ferry"):
            return
        batch.append((way.id, json.dumps({key: way.tags[key] for key in keys if key in way.tags}, separators=(",", ":"))))
        if len(batch) >= 10000:
            db.executemany("INSERT INTO ways VALUES (?, ?)", batch)
            batch.clear()

WayIndex().apply_file(args.pbf)
db.executemany("INSERT INTO ways VALUES (?, ?)", batch)
db.commit()
print("Indexed ways:", db.execute("SELECT count(*) FROM ways").fetchone()[0])
db.close()
os.replace(temporary, output)
