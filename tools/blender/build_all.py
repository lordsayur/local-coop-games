# Build and export every Coin Clash model to apps/web/public/models/*.glb. Run inside Blender (MCP execute_blender_code or `blender -b -P`):
#   exec(open("/home/lordsayur/Projects/local-coop-games/tools/blender/build_all.py").read())
import importlib
import sys

sys.path.insert(0, "/home/lordsayur/Projects/local-coop-games/tools/blender")
import houses, lib, nature, props

for m in (lib, houses, props, nature):
    importlib.reload(m)
lib.clear()
lib._mats.clear()
jobs = [("rumah", houses.rumah), ("bangsal", houses.bangsal), ("pondok", houses.pondok), ("titi", houses.titi), ("perahu", props.perahu), ("truck", props.truck), ("crate", props.crate), ("tower", props.tower), ("fencepost", props.fencepost), ("fencerail", props.fencerail), ("lamppost", props.lamppost), ("bakul", props.bakul), ("tempayan", props.tempayan), ("palm", nature.palm), ("banana", nature.banana), ("fern", nature.fern), ("bush", nature.bush)]
jobs += [(k[0], (lambda k=k: houses.kayer(*k))) for k in houses.KAYER]
log = []
for i, (name, fn) in enumerate(jobs):
    o = fn()
    o.name = name
    log.append(lib.stats(o) + "  -> " + lib.export(o, name))
    o.location = ((i % 6) * 12, (i // 6) * 14, 0)
print("\n".join(log))
