# 3D solids
Solids are parametric: BOX, CYLINDER, CONE, SPHERE and TORUS, solids made from closed 2D profiles (EXTRUDE,
REVOLVE) and boolean results. Heights go along the Z axis of the current UCS.

BOX: first corner, opposite corner of the base, height.
  BOX 0,0,0 100,60,0 20
CYLINDER: center of base, radius, height. CONE: center, base radius, top radius (0 = pointed), height.
  CYLINDER 50,30,20 10 30
  CONE 150,30,0 15 0 40
SPHERE: center, radius. TORUS: center, radius, tube radius.
  SPHERE 250,30,15 15
  TORUS 350,30,0 20 5
EXTRUDE: closed profiles (circle, closed polyline, rectangle), "", height.
  RECTANGLE 0,100 @40,20
  EXTRUDE L "" 15
REVOLVE: closed profiles, "", two points of the axis, angle (360 = full turn).
  RECTANGLE 100,100 @10,30
  REVOLVE L "" 90,100 90,130 360
Turned parts (shafts, flanges, bushings) with chamfers or steps: draw the closed half-section in the XZ plane (UCS X
90: typed x is the radius, typed y is the height), go back to UCS W and REVOLVE it around Z. The chamfers are just
corners of the profile, so no edge picking is needed.
  UCS X 90
  PLINE 0,0 49,0 50,1 50,11 49,12 22,12 22,31 21,32 10,32 10,75.5 8.5,77 0,77 C
  UCS W
  REVOLVE L "" Z 360
Booleans: UNION (objects, ""), SUBTRACT (solids to keep, "", solids to remove, ""), INTERSECT (objects, "").
  CYLINDER 20,110,0 5 40
  SUBTRACT 1,101,1 "" L ""
FILLETEDGE / CHAMFEREDGE round or bevel solid edges. pick_edges(id, filters) lists the edges with a reference point
each (world coordinates, so work in UCS W): type those points at "Select an edge", then "" to end the selection and
"" to accept. R (FILLETEDGE) or D (CHAMFEREDGE) before the picks sets the size.
  pick_edges id face=+Z along=X  →  50,0,20 line len 100 along X faces +Z|-Y
  FILLETEDGE R 3 50,0,20 50,60,20 "" ""
Rounded profiles (a REVOLVE or EXTRUDE of a profile with arcs) are still simpler when the part is built from scratch.
SLICE cuts a solid with a plane.

Editing existing solids: prefer parameters to geometry. describe_object shows a solid as its history, one node per
line with its path; set_params(id, path, value) changes one value in one undo step, and the fillets and chamfers
above the change find their edges again.
    1C SOLID3D layer 0 box 0,0,0..100,60,20
    FILLETEDGE radius=2 edges=line@50,0,20
      0 SUBTRACT
        0.0 BOX origin=0,0,0 width=100 depth=60 height=20
        0.1 CYLINDER base=50,30,0 radius=10 height=20
  set_params 1C 0.1.radius 8        (hole Ø16)
  set_params 1C 0.1.base.x 30       (move the hole along X)
  set_params 1C radius 4            (root parameters have no node)
Angles (REVOLVE angle, PRISM rotation) are in degrees. Profiles of EXTRUDE, REVOLVE and SWEEP are shown but not
editable: change their height or angle, or rebuild them. An edge reference marked lost no longer touches an edge
(the geometry changed too much): pick_edges again and redo that fillet. Imported solids (BREP) only show their box
and faces: move, rotate or scale them, or combine them with booleans. SOLIDPARAM is the command behind set_params.

Points in 3D: type x,y,z. The UCS sets the working plane for profiles and primitives:
- UCS W (world, XY plane) · UCS X 90 (rotate the UCS 90° about its X axis: the XZ plane becomes the working plane)
  · UCS 3 origin pointX pointY (by three points) · UCS P (previous).
  UCS X 90
  CIRCLE 0,0 5
  UCS W
Views: -VIEW FRONT / TOP / RIGHT / SEISO (isometric)… changes the view of the active viewport (and sets that
view's UCS); VSCURRENT S (shaded), W (wireframe), H (hidden), SE (shaded with edges).
  -VIEW SEISO
  VSCURRENT S
  UCS W
