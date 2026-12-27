# Mixamo에서 받은 FBX(같은 캐릭터)의 동작 하나를 GLB로 바꾼다. 결과는 player-glb.mjs가 합친다.
# 사용법: blender -b --python scripts/motion-to-glb.py -- <입력.fbx> <동작 이름> <출력.glb>

import math
import sys

import bpy

source, name, target = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=source)
armature = next(o for o in bpy.data.objects if o.type == "ARMATURE")
# 미터 단위로 되돌리고, 타석에서 몸이 -z(glTF)를 보게 돌린다. batter.glb와 같은 규칙이다
armature.scale = (1, 1, 1)
armature.rotation_euler = (math.radians(90), 0, math.radians(-90))
action = bpy.data.actions[0]
action.name = name
bpy.context.scene.render.fps = 30
bpy.context.scene.frame_start, bpy.context.scene.frame_end = (int(f) for f in action.frame_range)
bpy.ops.export_scene.gltf(filepath=target, export_format="GLB", export_yup=True, export_animations=True, export_animation_mode="ACTIONS")
