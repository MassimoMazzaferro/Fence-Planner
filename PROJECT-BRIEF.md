# Fence Planner — Project Brief

## Purpose

A web app for planning fence installations. Users draw fence runs on a blank grid, enter actual dimensions, choose fence specifications, and receive a material list and a materials-only estimate.

## Drawing

* Blank canvas with a square grid. Grid scale is a visual guide; manually entered dimensions are authoritative.
* Users can create a fence line by clicking and dragging. 
* After a line is drawn, a prompt opens asking the length of this run.
* Once the length is known, terminal posts will automatically be created on each end.
* Once the length is known, the line posts will be automatically be placed every 10 feet.
* A new edge snaps to an existing endpoint when released on or near its post. The joined edges share one post. Dropping onto the interior of an edge splits it at the shared post to form a T-junction.
* Users can delete posts or edges and undo actions. Deleting a post also deletes its connected edges.
* An edge can be selected using a box selection. Only one edge is selected at a time.
* A right-side panel shows and edits the selected edge's properties.
* Edge dimensions appear automatically beside each edge.
* Dimensions use separate feet and inches fields, with inches restricted to 0–11.
* Dimensions display rounded to the nearest inch.
* Maximum length: 250 feet per edge.

## Posts

* Post types are inferred from geometry: straight-through connections are line posts, changes in direction are corner posts, and single connections are end posts.
* Inferred types are visible and update when geometry changes.
* Users can override the inferred type.
* For ordinary residential fencing, posts may share the same size and length, but their fittings can differ.
* Shared posts are counted only once.
* If connected fence sections have different heights, the shared post uses the higher height.
* Line posts are automatically calculated using a fixed maximum spacing, tentatively 10 feet.
* Users can manually add posts, and automatic spacing recalculates around them.

## Fence specifications

* Planned fence types: chain link, composite wood, and Series 5000.
* Implement chain link first.
* Fence type and height can be changed for an individual edge through the right-side panel.

## Gates

* Select a free terminal post and choose **Add gate**. Corners, T-junctions, and endpoints already attached to a gate are ineligible.
* Chain-link gate widths are 40, 46, and 58 inches. The corresponding clear openings are 42, 48, and 60 inches, measured between the inside faces of the posts.
* Gate height follows the attached run, including later height changes.
* Adding a gate creates a second terminal post outward along the attached run’s axis. With 2⅜-inch posts, the center-to-center offsets are 44⅜, 50⅜, and 62⅜ inches.
* Users can continue drawing from the second gate post.
* Gate posts are classified as end posts.
* Material calculations include gate posts, hinges, latches, and required fittings.

## Material calculations

* Calculate all required materials for the selected fence specifications, including posts, chain link, tension bars, tension bands, brace bands, top rails, and other required shop materials.
* Product definitions and specifications are maintained by the developer.
* The user sees required materials and quantities, not individual product prices.
* The right-hand sidebar shows whole-plan quantities by default and switches to the selected run’s quantities. A selected run includes its shared terminal posts and dome caps. Whole-plan quantities count each physical post and cap once.
* Calculations account for shared posts, geometry, fence height, gates, and fittings.
* The shop can cut top rails to requested lengths.
* Material rules and the exact inventory will be defined during implementation.

## Estimate

* Show one materials-only estimate for the entire drawing.
* Estimate is based on fence type, height, total length, and relevant features such as posts, corners, and gates.
* No individual material prices are displayed.
* Pricing is fixed in the app initially, with dynamic pricing a possible future improvement.

## Accounts and saving

* Users can create their own accounts and log in.
* Users can save drawings to their accounts and access them from another device.
* Users can also download a plan as a file and reupload it later.
* Reuploading restores the drawing, dimensions, specifications, and material calculations.
* Material calculations update when the drawing is edited.
* Starting a new drawing requires confirmation.

## Printing

* Users can view the material list, download the plan, and print it.
* Print options allow users to independently include or exclude the drawing, material quantities, and estimate.

## Development approach

Build incrementally. Do not implement the entire application at once. Start with a working canvas and basic drawing interactions, then add dimensions, specifications, calculations, gates, saving, and authentication in separate milestones. Do not invent additional features or make unresolved business-rule decisions without asking.
