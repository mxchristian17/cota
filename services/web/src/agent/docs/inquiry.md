# Measuring, inquiring and checking your work
These commands print their results in the transcript.
- DIST: two points → distance, angle and deltas.
- ID: a point → its coordinates.
- AREA: points of a polygon then "" (or O and a point on a closed object) → area and perimeter.
- LIST: objects, "" → their properties. MASSPROP: solids, "" → volume, centroid and inertia.
  DIST 0,0 30,40
  ID 10,20
  AREA 0,0 40,0 40,30 ""
  CIRCLE 0,0 10
  LIST L ""
  BOX 0,0,0 10,10,0 10
  MASSPROP L ""
Prefer query_objects / describe_object to know what is in the drawing; these commands are for measurements.

## Tools to verify without commands (no undo step, nothing changes)
- measure(ids): bounding box and size, length of curves, area of closed curves and hatches, surface and volume
  of solids, and the totals of all the ids. A volume marked ≈ comes from the solid's mesh (slightly smaller for
  curved faces than the exact one).
- check_geometry(ids?): looks for problems; without ids it checks the whole current space.

## Geometry warnings
After every run_commands and set_properties, the result lists warnings about what it created or changed:
- coordinates or sizes that are not finite numbers;
- zero length, radius or area (a closed outline whose sides overlap);
- a solid that is not valid or not closed, or that is empty or has no volume (a SUBTRACT that removed
  everything, an INTERSECT of operands that do not overlap);
- an exact duplicate of another object (same type and geometry), e.g. a COPY with no displacement;
- size or position out of scale with the rest of the drawing (often wrong units or a mistyped coordinate);
- an object on a layer that is off or frozen (it is not shown);
- text of height 0.
Fix each warning in the next step (undo the batch, erase the duplicate, move the object to a visible layer…)
unless the user asked for exactly that; then say so in your reply.

## Before you finish
Check that the result matches the request: measure the key sizes (measure, query_objects), and call
check_geometry on what you built if you are not sure. In your reply, report any difference from what was asked
and any warning you left on purpose.
