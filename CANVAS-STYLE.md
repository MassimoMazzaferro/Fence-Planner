## Canvas Look
The canvas should take up the whole screen/window. 
Each grid square should represent 8 feet 
The lines of the guide squares should be bold, but not distracting. 
The right-hand sidebar shows materials for the complete plan when no run is selected. When a run is selected, it shows that run’s materials, including its shared terminal posts and dome caps. The whole-plan view counts each physical post and cap once.

## Functionality 
-The user must be able to zoom in and out on their plan using the mouse wheel. 
-left click initiates a run drawing
-right click allows the user to pan across the canvas.
-When drawing a line, it should snap to the grid line if the angle is less than 10degrees from 90
-When drawing a line, the numbers representing it's length in feet and inches should follow the cursor. This length will match the grid layout (as in, an 8 foot fence should take the length of 1 grid edge)
-One grid square always represents 8 feet, regardless of whether the user is zoomed in or not
-Users are able to draw a line by left clicking and dragging. They will not create posts in this iteration.
-a run less than 1 foot is disregarded.
-A run is ended when the user releases left click.
-- Drag onto or near an existing run endpoint to snap to that point. The canvas highlights the connection while dragging. Release to join the runs and reuse the same post. Endpoint snapping takes priority over angle snapping.
-- Start a new drag at an existing endpoint to draw outward from it. To make a T, draw toward the interior of an existing run and release when the junction is highlighted. The existing run splits at that point.
-holding left click on a run allows the user to select it. Selecting it allows us to do three separate functions with this edge. They can 1.delete it, 2. move it 3. change its length
-- 1. once the edge is selected, they can press a red button to delete the edge, removing it completely.
--2. once the edge is selected, they will be able to drag the edge to move it. 
--3. once the edge is selected, they will be able to click on the number representing it's length and alter it. if they alter it, the visual must represent this new length.
- Select a free terminal post to enable **Add gate**. A corner, T-junction, or endpoint already attached to a gate is ineligible.
- **Add gate** asks for a 40-, 46-, or 58-inch gate. The gate inherits the attached run’s height and updates when that run’s height changes.
- Place the second terminal post outward along the attached run’s axis, away from the existing fence. Leave 42, 48, or 60 inches between the inside faces of the posts, respectively. With 2⅜-inch posts, the center-to-center offsets are 44⅜, 50⅜, and 62⅜ inches.
- Start a new run by clicking and dragging from the second gate post.


## Plan Design
-Corner posts will be desginated by a solid black square
-Line posts will be desginated by a hollow black circle.






