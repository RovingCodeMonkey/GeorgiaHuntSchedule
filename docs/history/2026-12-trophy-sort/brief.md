# Project: Georgia Public Hunting Lands Trophy Deer Ranking & Dataset

> The owner's original brief (Dec 22, 2026), kept for its list of areas. [The plan](README.md) replaces its method,
> estimates and deliverables.

## Objective

Generate a comprehensive, structured dataset (`georgia_public_hunting_areas_deer_ranking.csv` and accompanying Python generator script `build_ga_deer_ranking.py`) ranking all **155 public hunting areas in Georgia**—including Wildlife Management Areas (WMAs), National Forests (USFS), Public Fishing Areas (PFAs), Voluntary Public Access (VPAs), National Wildlife Refuges (NWRs), State Parks with quota hunts, Military Installations, and Corps of Engineers lake lands—from **biggest to smallest** based on trophy whitetail deer antler potential.

## Data Sources & Methodology

1. **Official Public-Land Records (Primary Anchor):**
   - Source: Georgia Outdoor News (GON) _Triple-Digit WMA Bucks_ registry and official Boone & Crockett (B&C) / Pope & Young (P&Y) state deer records.
   - Rank properties with verified entries strictly from highest to lowest net B&C score.
   - Notation: Append `*` to non-typical net scores (e.g., `215 7/8*`).
   - Weapon / Method-of-Take Codes:
     - `Firearm (Default)` — No letter code in GON records (modern centerfire rifle or shotgun).
     - `Bow (b)` — Archery kill (compound, recurve, longbow).
     - `Muzzleloader (m)` — Primitive weapons kill.
     - `Crossbow (c)` — Crossbow kill.
     - `Pick-up (p)` — Found dead/shed skull, not hunter-harvested.

2. **Unscored Public Lands Estimation (Secondary Cross-Reference):**
   - For public hunting tracts with no official B&C entry in the WMA registry (due to newer acquisition dates, youth/specialty restrictions, or unsubmitted harvests), estimate their public-land trophy ceiling by cross-referencing the host county's all-time B&C record from GON Georgia Deer Records.
   - Apply a **78%–85% public-land adjustment factor** to the host county record, weighted by tract acreage, quota vs. open sign-in management, antler restrictions (e.g., 4 points on one side or 15" spread), and regional hunter consensus from the GON Forum (`https://gon.com`):
     - **Middle Georgia & Flint/Ocmulgee River Corridors (WRD Regions 3, 4, 5):** Highest-odds trophy regions due to agricultural borders and quota age-structure management.
     - **North Georgia Mountains (WRD Regions 1, 2):** Lower deer densities and acorn-dependent mast cycles, but remote ridges yield 5.5–7.5+ year-old heavy-antlered bucks.
     - **Coastal Plain & Barrier Islands (WRD Region 6):** High deer sightings, but sandy soils and island genetics cap typical mature bucks around 100"–120".
   - Prefix estimated scores with `~` (e.g., `~158"`) and set `Weapon_Type` to `N/A (Unscored)`.

3. **County Record Secondary Reference:**
   - Include the host county's all-time B&C record as a secondary column for _every_ property (both scored and unscored) to show surrounding genetic potential.

## Required CSV Schema (`georgia_public_hunting_areas_deer_ranking.csv`)

Create a clean CSV with the following columns:

- `Rank` (Integer, `1` to `155`)
- `Public_Hunting_Area` (String, official property name and unit/tract if applicable)
- `Score` (String, e.g., `215 7/8*`, `160 5/8`, `~158"`, `<100"`)
- `Score_Type` (Enum: `Official` | `Unscored Estimate`)
- `Weapon_Type` (Enum: `Firearm (Default)` | `Bow (b)` | `Muzzleloader (m)` | `Crossbow (c)` | `Pick-up (p)` | `N/A (Unscored)`)
- `County_Record_Reference` (String, e.g., `Putnam 215 7/8*`, `Laurens 195 2/8*`)

## Complete Master Dataset (All 155 Properties)

Include all 155 records below in exact ranked order (`Rank | Public_Hunting_Area | Score | Score_Type | Weapon_Type | County_Record_Reference`):

1 | B.F. Grant WMA | 215 7/8* | Official | Firearm (Default) | Putnam 215 7/8*
2 | Coosawattee WMA | 192 4/8* | Official | Firearm (Default) | Gilmer 192 4/8*
3 | Oconee National Forest (General USFS Land) | 188 0/8* | Official | Firearm (Default) | Jasper 188 0/8*
4 | Flint River WMA | 177 2/8* | Official | Bow (b) | Dooly 201 4/8*
5 | Ocmulgee WMA | 162 4/8* | Official | Firearm (Default) | Pulaski 189 0/8*
6 | Cohutta WMA | 160 5/8 | Official | Firearm (Default) | Murray 175 1/8
7 | Oaky Woods WMA | 160 1/8 | Official | Firearm (Default) | Houston 196 2/8*
8 | Blue Ridge WMA | 159 4/8 | Official | Firearm (Default) | Fannin 168 4/8
9 | Piedmont National Wildlife Refuge (NWR) | ~158" | Unscored Estimate | N/A (Unscored) | Jasper 188 0/8*
10 | Fort Stewart | ~156" | Unscored Estimate | N/A (Unscored) | Bordering Evans 223 6/8*
11 | Hannahatchee Creek WMA | 155 6/8 | Official | Firearm (Default) | Stewart 182 1/8*
12 | Clybel WMA | 154 2/8 | Official | Firearm (Default) | Jasper 188 0/8*
13 | Flat Creek PFA | 154 0/8 | Official | Bow (b) | Houston 196 2/8*
14 | Montezuma Bluffs WMA | 153 6/8 | Official | Bow (b) | Macon 236 1/8*
15 | Cedar Grove VPA | ~152" | Unscored Estimate | N/A (Unscored) | Laurens 195 2/8*
16 | West Point WMA | 150 3/8 | Official | Firearm (Default) | Troup 181 2/8
17 | Tuckahoe WMA | 150 2/8 | Official | Firearm (Default) | Screven 184 5/8
18 | Dawson Forest WMA | 149 5/8 | Official | Firearm (Default) | Dawson 165 4/8
19 | Bond Swamp NWR | ~148" | Unscored Estimate | N/A (Unscored) | Twiggs 182 3/8*
20 | Chickasawhatchee WMA | 147 3/8 | Official | Muzzleloader (m) | Dougherty 194 2/8*
21 | Paulding Forest WMA | 147 0/8 | Official | Firearm (Default) | Polk 171 5/8
22 | Rich Mountain WMA | 146 5/8 | Official | Firearm (Default) | Gilmer 192 4/8*
23 | Cedar Creek WMA | 145 6/8 | Official | Firearm (Default) | Putnam 215 7/8*
24 | Lanahassee Creek WMA | 145 5/8 | Official | Firearm (Default) | Webster 178 6/8
25 | Ocmulgee WMA – West Lake Tract | ~145" | Unscored Estimate | N/A (Unscored) | Bleckley 167 0/8
26 | Lake Burton WMA | 144 4/8 | Official | Firearm (Default) | Rabun 164 1/8
27 | Rum Creek WMA & Berry Creek Tract | 144 0/8 | Official | Firearm (Default) | Monroe 240 3/8*
28 | Hitchiti Experimental Forest | ~144" | Unscored Estimate | N/A (Unscored) | Jones 181 2/8*
29 | Joe Kurz WMA | 143 1/8 | Official | Bow (b) | Meriwether 186 4/8*
30 | Cooper's Creek WMA | 143 0/8 | Official | Firearm (Default) | Fannin 168 4/8
31 | River Bend WMA | 142 2/8 | Official | Firearm (Default) | Laurens 195 2/8*
32 | Ogeechee WMA | 142 0/8 | Official | Firearm (Default) | Jefferson 182 4/8*
33 | CFL VPA Tracts (Brown Springs, Ingram, WR Bean, Parkers Mill) | ~142" | Unscored Estimate | N/A (Unscored) | Talbot 180 2/8
34 | Coleman River WMA | 141 1/8 | Official | Firearm (Default) | Rabun 164 1/8
35 | Treat Mountain VPA / WMA | 140 4/8 | Official | Firearm (Default) | Polk 171 5/8
36 | Warwoman WMA | 140 3/8 | Official | Firearm (Default) | Rabun 164 1/8
37 | Chattahoochee National Forest (General USFS Land) | ~140 0/8 | Official | Firearm (Default) | Murray 175 1/8
38 | Hard Labor Creek State Park | ~140" | Unscored Estimate | N/A (Unscored) | Walton 178 2/8
39 | F.D. Roosevelt State Park | ~140" | Unscored Estimate | N/A (Unscored) | Harris 185 2/8*
40 | Fishing Creek WMA | ~140" | Unscored Estimate | N/A (Unscored) | Wilkes 216 2/8*
41 | Alexander WMA | 139 1/8 | Official | Bow (b) | Burke 188 6/8*
42 | Big Lazer Creek WMA | 138 5/8 | Official | Firearm (Default) | Talbot 180 2/8
43 | Di-Lane WMA | 138 5/8 | Official | Bow (b) | Burke 188 6/8*
44 | Sprewell Bluff WMA | 138 4/8 | Official | Bow (b) | Meriwether 186 4/8*
45 | Lake Russell WMA | 138 2/8 | Official | Firearm (Default) | Habersham 164 5/8
46 | Chestatee WMA | 137 4/8 | Official | Firearm (Default) | White 162 0/8
47 | Dixon Memorial WMA | 137 4/8 | Official | Firearm (Default) | Ware 169 4/8
48 | Redlands WMA | 137 4/8 | Official | Firearm (Default) | Oglethorpe 184 2/8*
49 | Mayhaw WMA | 137 0/8 | Official | Firearm (Default) | Miller 179 0/8
50 | Horse Creek WMA | 136 1/8 | Official | Firearm (Default) | Telfair 249 5/8*
51 | Allatoona WMA & Corps Lands | 135 6/8* | Official | Firearm (Default) | Bartow 174 1/8
52 | Gaither WMA | 135 6/8* | Official | Firearm (Default) | Newton 174 3/8
53 | Berry College WMA | 135 5/8 | Official | Firearm (Default) | Floyd 176 4/8
54 | Blanton Creek WMA | 135 2/8 | Official | Firearm (Default) | Harris 185 2/8*
55 | Silver Lake WMA | ~135" | Unscored Estimate | N/A (Unscored) | Decatur 183 5/8*
56 | Bartram Forest WMA | ~135" | Unscored Estimate | N/A (Unscored) | Baldwin 175 4/8
57 | Standing Boy Creek WMA / State Park | ~135" | Unscored Estimate | N/A (Unscored) | Muscogee 231 2/8*
58 | Chattahoochee Bend State Park | ~135" | Unscored Estimate | N/A (Unscored) | Coweta 176 2/8
59 | Fort Benning (Military Installation) | ~135" | Unscored Estimate | N/A (Unscored) | Muscogee 231 2/8*
60 | Chattahoochee Fall Line WMA – Fort Perry Tract | 134 7/8 | Official | Firearm (Default) | Marion 179 4/8
61 | Crockford-Pigeon Mountain WMA | 134 6/8 | Official | Bow (b) | Walker 172 3/8
62 | Bullard Creek WMA | 133 2/8 | Official | Firearm (Default) | Montgomery 178 4/8
63 | Grand Bay WMA | 133 1/8 | Official | Firearm (Default) | Lowndes 176 5/8
64 | River Creek, The Rolf & Alexandra Kauka WMA | 133 1/8 | Official | Firearm (Default) | Thomas 184 2/8*
65 | Dodge County PFA | ~133" | Unscored Estimate | N/A (Unscored) | Dodge 179 6/8
66 | Hugh M. Gillis PFA | ~133" | Unscored Estimate | N/A (Unscored) | Laurens 195 2/8*
67 | Griffin Ridge WMA | 132 6/8 | Official | Firearm (Default) | Long 166 2/8
68 | Chattahoochee WMA | 132 0/8 | Official | Firearm (Default) | White 162 0/8
69 | Oconee WMA | 132 0/8 | Official | Firearm (Default) | Putnam 215 7/8*
70 | Eufaula NWR | ~132" | Unscored Estimate | N/A (Unscored) | Stewart 182 1/8*
71 | Chattahoochee Fall Line WMA – Almo Tract | 131 0/8 | Official | Firearm (Default) | Talbot 180 2/8
72 | Elmodel WMA | 130 4/8 | Official | Bow (b) | Baker 181 5/8
73 | Pine Log WMA | 130 4/8 | Official | Firearm (Default) | Bartow 174 1/8
74 | Doerun Pitcherplant Bog WMA | 130 0/8 | Official | Firearm (Default) | Colquitt 182 4/8*
75 | Mistletoe State Park | ~130" | Unscored Estimate | N/A (Unscored) | Columbia 174 6/8
76 | J. Strom Thurmond / Clarks Hill Corps Lands | ~130" | Unscored Estimate | N/A (Unscored) | Wilkes 216 2/8*
77 | Panola Mountain State Park | ~130" | Unscored Estimate | N/A (Unscored) | Henry 178 5/8
78 | Fort Gordon (Military Installation) | ~130" | Unscored Estimate | N/A (Unscored) | Jefferson 182 4/8*
79 | Clarks Hill WMA (East & West) | 128 1/8 | Official | Firearm (Default) | Wilkes 216 2/8*
80 | Rocky Mountain Recreation Area & PFA | 128 1/8 | Official | Pick-up (p) | Floyd 176 4/8
81 | Dukes Creek WMA / Smithgall Woods | 127 4/8 | Official | Firearm (Default) | White 162 0/8
82 | Flat Tub WMA | ~127" | Unscored Estimate | N/A (Unscored) | Jeff Davis 168 0/8
83 | Balls Ferry WMA / State Park | ~127" | Unscored Estimate | N/A (Unscored) | Wilkinson 174 1/8
84 | Broad River WMA | ~127" | Unscored Estimate | N/A (Unscored) | Elbert 171 2/8
85 | Chattahoochee Fall Line WMA – Hilliard Plantation | 126 1/8 | Official | Firearm (Default) | Marion 179 4/8
86 | John's Mountain WMA | 126 1/8 | Official | Firearm (Default) | Floyd 176 4/8
87 | Beaverdam WMA | 126 0/8 | Official | Firearm (Default) | Laurens 195 2/8*
88 | Clayhole Swamp WMA | 126 0/8 | Official | Firearm (Default) | Glynn 159 4/8
89 | Sheffield WMA | 126 0/8 | Official | Bow (b) | Paulding 168 2/8
90 | Lake Seminole WMA & Corps Lands | 125 2/8 | Official | Firearm (Default) | Decatur 183 5/8*
91 | Sansavilla WMA | 124 7/8 | Official | Firearm (Default) | Wayne 165 3/8
92 | Ohoopee Dunes WMA | 124 6/8 | Official | Firearm (Default) | Emanuel 176 4/8
93 | Cochran's Creek VPA | ~124" | Unscored Estimate | N/A (Unscored) | Dawson 165 4/8
94 | Camp Thunder VPA | ~124" | Unscored Estimate | N/A (Unscored) | Upson 174 5/8
95 | Pleasant Valley VPA | ~124" | Unscored Estimate | N/A (Unscored) | Bartow 174 1/8
96 | Scotland Road VPA | ~124" | Unscored Estimate | N/A (Unscored) | Telfair 249 5/8*
97 | Yuchi WMA | 123 5/8 | Official | Firearm (Default) | Burke 188 6/8*
98 | Allen Creek WMA | 123 4/8 | Official | Bow (b) | Hall 166 5/8
99 | King Tract WMA | 122 0/8 | Official | Firearm (Default) | Floyd 176 4/8
100 | Paulks Pasture WMA | 122 0/8 | Official | Muzzleloader (m) | Glynn 159 4/8
101 | Alligator Creek WMA | 121 5/8 | Official | Firearm (Default) | Wheeler 173 2/8
102 | Hiltonia WMA | 121 4/8 | Official | Bow (b) | Screven 184 5/8
103 | Soap Creek WMA | 121 0/8 | Official | Firearm (Default) | Lincoln 171 4/8
104 | Richmond Hill WMA | 120 5/8 | Official | Firearm (Default) | Bryan 164 2/8
105 | Big Hammock WMA | ~120" | Unscored Estimate | N/A (Unscored) | Tattnall 185 4/8*
106 | Big Dukes Pond WMA | ~120" | Unscored Estimate | N/A (Unscored) | Jenkins 175 1/8
107 | Buck Shoals WMA | ~120" | Unscored Estimate | N/A (Unscored) | White 162 0/8
108 | Conasauga River WMA | ~120" | Unscored Estimate | N/A (Unscored) | Murray 175 1/8
109 | Otting WMA | ~120" | Unscored Estimate | N/A (Unscored) | Chattooga 166 4/8
110 | Tallapoosa River WMA | ~120" | Unscored Estimate | N/A (Unscored) | Haralson 163 0/8
111 | Walton WMA / Dove Field | ~120" | Unscored Estimate | N/A (Unscored) | Walton 178 2/8
112 | Zahnd WMA | ~120" | Unscored Estimate | N/A (Unscored) | Walker 172 3/8
113 | Red Top Mountain State Park | ~120" | Unscored Estimate | N/A (Unscored) | Bartow 174 1/8
114 | Fort Yargo State Park | ~120" | Unscored Estimate | N/A (Unscored) | Barrow 165 0/8
115 | Richard B. Russell State Park & Corps Lands | ~120" | Unscored Estimate | N/A (Unscored) | Elbert 171 2/8
116 | Tugaloo State Park & Hartwell Corps Lands | ~120" | Unscored Estimate | N/A (Unscored) | Franklin 163 4/8
117 | Don Carter State Park & Lake Lanier Corps Lands | ~120" | Unscored Estimate | N/A (Unscored) | Forsyth 168 4/8
118 | Swallow Creek WMA | 119 4/8 | Official | Firearm (Default) | Towns 158 6/8
119 | Ceylon WMA | 119 1/8 | Official | Firearm (Default) | Camden 156 4/8
120 | Perry Dove Field | 118 3/8 | Official | Bow (b) | Houston 196 2/8*
121 | Sandhills WMA (East & West) | 118 0/8 | Official | Bow (b) | Taylor 178 4/8
122 | Townsend WMA | ~118" | Unscored Estimate | N/A (Unscored) | Long 166 2/8
123 | Altamaha WMA (Butler, Champney, Rhetts, Lewis Islands) | ~117" | Unscored Estimate | N/A (Unscored) | Glynn 159 4/8
124 | Altama Plantation WMA | ~117" | Unscored Estimate | N/A (Unscored) | Glynn 159 4/8
125 | Canoochee Sandhills WMA | ~117" | Unscored Estimate | N/A (Unscored) | Bulloch 172 5/8
126 | Phinizy Swamp WMA | ~117" | Unscored Estimate | N/A (Unscored) | Richmond 165 2/8
127 | Upatoi Ravines Natural Area | ~117" | Unscored Estimate | N/A (Unscored) | Muscogee 231 2/8*
128 | McGraw Ford WMA | 116 0/8 | Official | Bow (b) | Cherokee 171 0/8
129 | Charles Hensen VPA | ~116" | Unscored Estimate | N/A (Unscored) | Dade 161 0/8
130 | Sapelo Island WMA | 115 4/8 | Official | Bow (b) | McIntosh 152 1/8
131 | Lola VPA / Collins Road VPA / Dupont VPA / McEntire Road VPA | ~115" | Unscored Estimate | N/A (Unscored) | Various smaller VPA tracts
132 | Hart County WMA | 114 6/8 | Official | Firearm (Default) | Hart 161 2/8
133 | Penholoway Swamp WMA | 114 4/8 | Official | Muzzleloader (m) | Wayne 165 3/8
134 | Wilson Shoals WMA | ~114" | Unscored Estimate | N/A (Unscored) | Banks 160 4/8
135 | Carter's Lake WMA & Corps Lands | ~114" | Unscored Estimate | N/A (Unscored) | Gilmer 192 4/8*
136 | J.L. Lester WMA | ~113" | Unscored Estimate | N/A (Unscored) | Polk 171 5/8
137 | Arrowhead WMA | ~113" | Unscored Estimate | N/A (Unscored) | Floyd 176 4/8
138 | Elbert County WMA | ~113" | Unscored Estimate | N/A (Unscored) | Elbert 171 2/8
139 | Lula Bridge WMA | ~113" | Unscored Estimate | N/A (Unscored) | Hall 166 5/8
140 | Little Satilla WMA | 112 6/8 | Official | Firearm (Default) | Wayne 165 3/8
141 | Mead Farm WMA | 111 5/8 | Official | Bow (b) | Burke 188 6/8*
142 | Savannah NWR | ~110" | Unscored Estimate | N/A (Unscored) | Effingham 168 4/8
143 | Okefenokee NWR (Suwanee Canal, Cowhouse, Pocket Units) | ~109" | Unscored Estimate | N/A (Unscored) | Clinch 158 2/8
144 | Banks Lake NWR | ~109" | Unscored Estimate | N/A (Unscored) | Lanier 162 4/8
145 | Tallulah Gorge WMA | 108 2/8 | Official | Firearm (Default) | Rabun 164 1/8
146 | Moody Forest WMA | 107 0/8 | Official | Firearm (Default) | Appling 167 4/8
147 | Alapaha River WMA | 105 4/8 | Official | Firearm (Default) | Irwin 174 2/8
148 | Chattahoochee Fall Line WMA – Blackjack Tract | 103 6/8 | Official | Bow (b) | Marion 179 4/8
149 | Ossabaw Island WMA | 103 1/8 | Official | Muzzleloader (m) | Chatham 154 2/8
150 | Blackbeard Island NWR | ~102" | Unscored Estimate | N/A (Unscored) | McIntosh 152 1/8
151 | Wassaw NWR | ~101" | Unscored Estimate | N/A (Unscored) | Chatham 154 2/8
152 | Harris Neck NWR | ~100" | Unscored Estimate | N/A (Unscored) | McIntosh 152 1/8
153 | Cumberland Island National Seashore | ~100" | Unscored Estimate | N/A (Unscored) | Camden 156 4/8
154 | Albany Nursery WMA | ~100" | Unscored Estimate | N/A (Unscored) | Dougherty 194 2/8*
155 | Appling / Indian Ford / London Farms / Rogers Dove Fields & Buford Trout Hatchery | <100" | Unscored Estimate | N/A (Unscored) | Dove/fishery specialty tracts

## Workspace Deliverables

1. Write a clean Python script (`build_ga_deer_ranking.py`) that builds, validates, and exports `georgia_public_hunting_areas_deer_ranking.csv`.
2. Structure the data cleanly so additional enrichment columns—such as `DNR_WRD_Region`, `Acreage`, `Access_Type` (Quota vs. Open Sign-In), `Antler_Restrictions`, and `Season_Dates`—can be easily joined or queried in future tasks.
