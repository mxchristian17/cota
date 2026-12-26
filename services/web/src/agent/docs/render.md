# Realistic render: scene, materials and animation
The render shows solids, meshes, regions and blocks with them, on visible layers. Its scene is saved in the drawing.
These tools do not use the command line; each call that changes something is one undo step. Start with
get_render_scene. Positions are in drawing units, world coordinates, Z up; sizes of lights and textures in mm.

Azimuth is where something comes from, seen from above: 0 = +Y, 90 = +X, 180 = −Y (the front), 270 = −X.
"From the left" of a model that faces −Y is 270; front left, 225; front right, 135. Elevation is the height angle.

## edit_render_scene
- settings.lighting: studio (neutral, soft reflections: products and furniture), softbox (one large soft light),
  sun (sky and sun: outdoors), overcast, night (dark: add lights). It also changes the backdrop to suit.
- Sun: sunAzimuth, sunElevation (noon 60, afternoon 25, sunset 5 to 10), turbidity (2 clear, 10 haze), clouds (0 to 1).
- environment: a photo that lights and reflects (interior, studio, garden, morning, sunset, overcast, night).
  environmentLightFrom turns it. Files of the user are loaded by the user, in Render.
- envIntensity (brightness, 1), envRotation, backdrop (none, floor, cyclorama, ground: the ground of the photo),
  backdropColor, showSky, backgroundColor, transparent, edgeWidth (soft edges, mm; 0.8).
- Image: width, height, samples (128; 512 for glass or dark interiors), denoise, toneMapping (agx, aces, neutral, linear).
- cameras: frame is the easy way: it stands on that side and fits the model (or ids) in the picture. A low camera
  has elevation 0 to 5; a usual one, 15 to 25. For interiors use position and target, 24 mm and straightVerticals.
  fStop 0 keeps all in focus; 2.8 blurs what is not at focus. exposure in stops.
- lights: area (a panel, size in mm), spot (angle, softness), point (a bulb). Without intensity it gets one that
  suits its distance. Lamps in the model shine with a Light material (LED strip, Warm light).
{"tool":"edit_render_scene","args":{"settings":{"lighting":"sun","sunAzimuth":240,"sunElevation":22},"cameras":[{"name":"Low left","frame":{"azimuth":235,"elevation":4},"focalLength":35}]}}
{"tool":"edit_render_scene","args":{"environment":"interior","environmentLightFrom":270}}

## edit_materials
Search first, then assign by name: a library material is copied into the drawing when it is used. Families: Wood,
Melamine & boards, Metal, Glass, Stone & ceramic, Fabric & leather, Paint & plastic, Construction, Light.
An object uses its own material, or that of its layer, or its color. To change a library material for one job, create
one from it.
- Main parameters: color, roughness (0 mirror, 1 matte), metalness (1 for metals), specular, transmission (1 for glass)
  with ior and attenuationColor, bump (mm), clearcoat (varnish, 0 to 1), sheen (fabric), emission (light of its own),
  opacity, anisotropy (brushed), mapWidth and mapHeight (real size of one repeat of the texture), mapRotation.
- maps: a texture for color, roughness, metalness, bump, normal, opacity or emission. An image must already be in the
  drawing (get_render_scene lists its key).
- Faces: assign and map take faces, to change only some of a solid: a direction ("+Z"), "flat", "round", "holes" (round and
  hollow) or a point on the face ("50,0,20"). material null gives a face back the material of its object.
- Turned, milled and knurled parts: the Metal finishes ("Turned steel"…) already make rings on the ends and lines around the side.
- map: how the texture sits. type: auto (follows each face, round ones unrolled), planar, box, cylinder, sphere, shrink (one pole,
  below), polar (rings around a center), face (a whole copy on each face). It fits the object or the faces by itself; facing
  (X, Y, Z, -X…), center and size (drawing units; diameter first in round ones) move it. repeats [across, up] fits so many
  copies; null is the real size of the texture. offset (mm, or parts of a copy with repeats), rotation (degrees), mirror
  [across, up], flatEnds (cylinder). reset goes back to auto, or to that of the object in a face.
{"tool":"edit_materials","args":{"search":{"text":"walnut"}}}
{"tool":"edit_materials","args":{"assign":[{"material":"Walnut melamine","layers":["Doors"]}]}}
{"tool":"edit_materials","args":{"create":[{"name":"Green lacquer","from":"Satin green","params":{"color":"#2f5d46","roughness":0.3}}]}}
{"tool":"edit_materials","args":{"assign":[{"material":"Walnut melamine","ids":["e1"],"faces":["+Z"]}],"map":[{"ids":["e1"],"faces":["+Z"],"type":"planar","repeats":[1,1]}]}}

## edit_animation
Tracks and their keys (seconds:value): camera "0:Camera 1, 4:Camera 2" (moves between cameras of the scene), sun
"0:90/10, 6:240/35" (azimuth/elevation), orbit "0:0, 8:360" (degrees around the model), joint "0:0, 2:90" (a joint of
the assembly, degrees or units), views "0:Front, 4:Iso" (saved views), explode "0:0, 3:1" (parts apart).
{"tool":"edit_animation","args":{"name":"Turntable","duration":8,"tracks":[{"kind":"orbit","keys":"0:0, 8:360"}],"output":{"format":"webm"}}}

## Pictures
render_preview returns a quick picture: look at it after setting light and camera, fix what is wrong, and look again.
render_image makes the final one in Render (or the video of an animation). It takes minutes and always asks the user:
call it only when they want the final result, and tell them the preview looks right first.
