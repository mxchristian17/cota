# Rendering

Photorealistic images of your model, calculated on your own computer.

![A walnut and travertine sideboard rendered in Cota](../images/render-sideboard.jpg)

Press **Render** in the top bar, open the **Render** tab next to **Model**, or type `RENDER`. The view takes the whole
window and starts with a camera, studio light and the colors of your layers: there is nothing to set up first.
**Model** (top left) or <kbd>Esc</kbd> with nothing selected goes back to the drawing.

It renders solids, meshes, regions and the blocks that contain them. Lines, texts, dimensions and hatches do not
appear.

1. In **Scene**, arrange materials, cameras and lights on the model. Nothing is rendered yet, so it stays light.
2. **Preview** makes a quick picture that gets sharper while you watch.
3. **Render image** makes the final one, at the size and quality you chose.

## The view

![The Scene view: the model with a spot light being placed, the scene tree, the material library and the settings](../images/render-scene.jpg)

| Where | What it does |
| --- | --- |
| Center, **Scene** | Your model, with the navigation of Model and approximate materials. A click picks a part, more clicks add parts, <kbd>Shift</kbd>+click takes one out. **Faces** picks single faces instead. Cameras and lights appear here and are moved by dragging them. |
| Center, **Image** | The last picture. If the scene changed since, **Update** makes it again; with **Auto update** it follows every change. |
| Left | The scene: cameras, environment, lights, image and animation. Below, the material library. |
| Right | The settings of what you picked: a material, a camera, a light, the environment, the image or the animation. |
| Bottom | The timeline, when you open **Animation**. |

On a phone the model is on top and **Scene**, **Materials**, **Settings** and **Animation** are tabs below it.

## Materials

Every parameter is there: color, roughness, metal, transparency, relief, reflection and refraction, varnish, fabric
sheen, iridescence, own light and cutout, each with its texture. The basic ones are open and the rest is folded.

- **Textures** are calculated by Cota (wood, marble, brushed metal, fabric, concrete, grass…) or are your own pictures.
  Their size is in millimeters, so a wood grain has its real size on any part.
- **Several parts at once.** When their values differ the field shows `*VARIES*`. Changing one changes only that
  parameter in all of them, in a single undo step.
- If other parts use the same material Cota says how many will change; **Change only the selected** makes a copy.
- Without its own material, a part uses the one of its layer, or the color of the layer.
- Materials are saved in the drawing and travel with `COPY`, blocks, the clipboard and `MATCHPROP`. DWG, DXF and STEP
  do not store them.

You can do the same without leaving the drawing: [`MATERIALS`](../reference/insert.md#materials) opens the library and
the editor as a panel, and Properties has a **Render material** row.

### Single faces

![A turned bolt with a knurled head and a bronze bushing](../images/render-machined.jpg)

Switch from **Parts** to **Faces**, pick the faces and choose a material, or drag one onto a face. The bolt of the picture is
[`perno-torneado.cota`](../../examples/perno-torneado.cota): one material on the part and another on the side of its head.

- **Similar faces** adds the faces of the same part with the same shape and size, such as all the holes of a diameter.
- The material follows its face when the part changes a dimension, moves, is copied, cut or joined. When a part is
  subtracted from another, the hole takes the material of the face that made it.
- Changing a parameter on a face that uses the material of the part gives that face its own. The part stays as it was.
- A new material on the part leaves alone the faces that already have theirs.
- Faces are picked in Render and only on solids. A mesh, a region or a block has one material.

### Machined finishes

**Machining › Finish** puts tool marks on a material. The library has them ready in *Metal* (turned steel, milled aluminum,
knurled steel…).

| Finish | What it leaves | What you set |
| --- | --- | --- |
| **Turned** | A helix on the side and a spiral on the end, which looks like rings | Feed per turn, depth, direction |
| **Milled** | The arcs of the cutter, pass by pass | Feed, cutter, step over, direction |
| **Ground** | Fine, irregular lines | Grain, depth, direction |
| **Knurled** | Diamonds, or lines along the part with the angle at 0 | Pitch, depth, angle |

They exist only in the picture: the volume, the drawings and the size of the file stay the same. From far away the marks are
too small to tell apart and what remains is the stretched reflection, as on real metal.

### Threads

The threads of [standard parts](3d-modeling.md#standard-parts) and the ones made with `THREAD` have their real profile, depth
and pitch in the final image, when they are large enough to be seen. The solid stays the same: for 3D printing, the part still
has a smooth shaft.

### Mapping: how a texture is laid

The **Mapping** section belongs to the parts or faces you picked, not to the material, so two parts with the same material
can have it laid in different ways.

| Type | Use it for |
| --- | --- |
| **Automatic** | The initial one. Flat faces are laid straight, and shafts, holes, cones and fillets are unrolled at real size |
| **Planar** | A logo or a label on a face |
| **Box** | Parts with straight sides |
| **Cylindrical** | Around an axis; *Flat ends* keeps the ends flat |
| **Spherical**, **Shrink wrap** | Balls and rounded shapes, with two poles or only one |
| **Rings** | Rings around a center, with any texture |
| **One per face** | A whole copy on each face |

- **Real size** uses the millimeters of the material; **Repeats**, as many copies as you say.
- **Move**, **Rotate** and **Resize** are dragged on the model. Rotation stops every 45° and goes free with <kbd>Shift</kbd>.
- **Facing** turns it to an axis, to a face you click or to the view. **Fit** adjusts it to what you picked, **Center** centers
  it, **Undistort** gives the texture its proportions back and **Region…** puts it in a rectangle you drag.
- **Copy from…** takes the mapping of another part. **Reset** goes back to the automatic one, or to the one of the part.
- With several parts or faces picked, one mapping goes around all of them and the texture continues from one to the next.

### The library

The materials come in families: wood, melamine and boards, metal, glass, stone and ceramic, fabric and leather, paint
and plastic, construction, and light. Open one and narrow it down (light, medium or dark woods; steels, bronzes and
brasses…), or search. The star keeps your favorites at hand.

**Your libraries** hold the materials you make, in folders. They are saved inside the drawing, so they travel with it,
and you can export one to a file and import it in another drawing.

## Light and camera

- **Studio** and **Dramatic** are for furniture and products, **Night** for lamps and glowing materials, **Sunlight**
  and **Overcast** for buildings. In Sunlight you set the direction and height of the sun, the clouds and the haze.
- **Photo environments** light the model with a 360° photo and surround it: seven come with Cota, and **Import HDRI**
  takes your own equirectangular `.hdr` or `.exr` files (or drop one on the view). The model stands on the ground of the
  photo and leaves its shadow there. Turn the photo with the slider or by dragging the mark of its strongest light. It is
  saved inside the drawing, 2K wide or 4K if you ask for it, and Cota shows how much it adds.
- **Your lights:** **Panel**, **Spot** and **Bulb**. Click where the light goes and then what it lights. Drag the light,
  its target or the edge of its beam; the settings have brightness, color and exact positions.
- **Cameras:** as many as you want. Place one with two clicks, where it stands and what it looks at, or make one from the
  current view. **Look through** shows its picture in the view, and moving the view aims it. Each camera has its lens in
  millimeters, exposure, straight verticals for architecture, and depth of field with click to focus. One of them
  renders; choose it with **Render with this**.

![A house with a pool rendered in Cota with sun and sky](../images/render-house.jpg)

## The final image

In **Output › Image** choose the shape, the size and the quality, then press **Render image**. You can stop it at any time.
**Save** writes a PNG (with a transparent background if you turn it on) or an EXR with all the light, for retouching.
The clipboard works too.

The time depends on your graphics card, the size and the scene. As a reference, on a laptop with integrated graphics
(Intel UHD 620) the sideboard above, at 1600 × 1000 and 96 samples, took about 10 minutes and the house, with its
vegetation, at 1600 × 900 and 110 samples, about 19. The preview is much faster.

## Animation

**Output › Animation** opens the timeline with the [animations](../reference/insert.md#animate) of the drawing. A track
can move the camera through the cameras of the scene, turn around the model, move the sun through the day, move the
joints of an assembly or take it apart. Move the playhead, arrange the scene and add a key.

**Render animation** makes every frame with the render engine and saves a WebM video, a GIF or numbered PNG images in a
zip. It makes one frame first and tells you how long the rest will take. If you stop it, the finished frames are kept.
Keep the tab in view while it works.

## With the agent

The [agent](agent.md#render-materials-and-animation) can do all of this from what you ask: materials, light, cameras,
animations and previews that it looks at to correct them. **Agent** opens its panel beside the scene.

## What it needs

The main engine uses **WebGPU**. In a browser without WebGPU, Cota uses **WebGL 2**: a few parameters (anisotropy,
dispersion, translucency and diffuse roughness) have no effect there, and the editor marks them.

Both engines clean the noise at the end with Open Image Denoise, on your computer: the final image, each frame of an animation
and the preview when it finishes. Turn it off with **Clean the noise at the end**, in *Image*. With very few light rays per
pixel, very fine texture can be lost with the noise; more rays keep it.

Nothing is uploaded: the drawing, the textures, your HDRI files and the images stay on your computer. The only exception
is the agent, if you use it: its previews go to the AI provider you chose, like the captures of the view.

## Limits

- No caustics (light focused by glass or water), hair or particles.
- Meshes, regions and blocks have one material each; only solids can have one per face.
- When a drawing has more than 30,000 textured triangles, the Scene view lays the textures without a mapping of their own as
  a box. The image is always right.
- The whole image is kept in the memory of the graphics card: very large sizes may not fit on a small one.
- Phones and small computers use smaller textures, a smaller preview and a smaller final picture (about 2.5 megapixels
  on a phone; Cota tells you when it reduces the size). Each part carries only the detail that can be told apart in the
  picture, and gets more when the camera comes closer, so large assemblies open too. If the drawing is still too large
  for the device, a message says so before starting: go back to the model or choose **Render anyway**.
- The photo environments that come with Cota are 1024 pixels wide: good for light and reflections, soft as a background.
