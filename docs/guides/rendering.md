# Rendering

Photorealistic images of your model, calculated on your own computer.

![A walnut and travertine sideboard rendered in Cota](../images/render-sideboard.jpg)

Press **Render** in the top bar, open the **Render** tab next to **Model**, or type `RENDER`. The view takes the whole
window and starts right away with studio light and the colors of your layers: there is nothing to set up first.
**Model** (top left) or <kbd>Esc</kbd> with nothing selected goes back to the drawing.

It renders solids, meshes, regions and the blocks that contain them. Lines, texts, dimensions and hatches do not
appear.

## The view

| Where | What it does |
| --- | --- |
| Left, top | The model, to pick parts. A click adds a part, <kbd>Shift</kbd>+click takes it out, a drag selects with a window. Right drag turns it. It has its own camera: it does not move the picture. |
| Left, bottom | The material library. A click applies a material to the selected parts; you can also drag one onto a part. |
| Center | The picture. It starts noisy and gets sharper by itself. Orbit, pan and zoom as in Model. |
| Right | **Material**, **Light**, **Camera** and **Image**. |

On a phone the picture is on top and the panels below; **Pick parts** switches to the model.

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

## Light and camera

- **Studio** and **Dramatic** are for furniture and products, **Night** for lamps and glowing materials, **Sunlight**
  and **Overcast** for buildings. In Sunlight you set the direction and height of the sun, the clouds and the haze.
- **Your lights** adds lights of your own to the scene.
- **Camera** has ready angles, the lens in millimeters, straight verticals for architecture, and depth of field with
  click to focus.

![A house with a pool rendered in Cota with sun and sky](../images/render-house.jpg)

## The final image

In **Image** choose the shape, the size and the quality, then press **Render image**. You can stop it at any time.
**Save** writes a PNG (with a transparent background if you turn it on) or an EXR with all the light, for retouching.
The clipboard works too.

The time depends on your graphics card, the size and the scene. As a reference, on a laptop with integrated graphics
(Intel UHD 620) the sideboard above, at 1600 × 1000 and 96 samples, took about 10 minutes and the house, with its
vegetation, at 1600 × 900 and 110 samples, about 19. The preview is much faster.

## What it needs

The main engine uses **WebGPU** and cleans the noise with Open Image Denoise. In a browser without WebGPU, Cota uses
**WebGL 2** and says so: it does not clean the noise, so it needs more samples, and a few parameters (anisotropy,
dispersion, translucency and diffuse roughness) have no effect; the editor marks them.

Nothing is uploaded: the drawing, the textures and the images stay on your computer.

## Limits

- No caustics (light focused by glass or water), hair or particles.
- Materials go on whole parts, not on single faces.
- The whole image is kept in the memory of the graphics card: very large sizes may not fit on a small one.
- Phones and small computers use smaller textures, a smaller preview and a smaller final picture (about 2.5 megapixels
  on a phone; Cota tells you when it reduces the size). Each part carries only the detail that can be told apart in the
  picture, and gets more when the camera comes closer, so large assemblies open too. If the drawing is still too large for the device, a message says so before
  starting: go back to the model or choose **Render anyway**.
