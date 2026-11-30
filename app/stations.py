"""Stations in the Etowah River basin (HUC8 03150104) that report in real time.

Main-stem stations are listed upstream to downstream. `nws` is the National Weather Service gauge id
(flood stages + forecasts). `wq` marks continuous water-quality stations.
"""

HOME = "02389150"  # Etowah River at GA 9 near Dawsonville: the headline gauge

MAIN_STEM = [
    dict(id="02388975", name="Etowah River at GA 136", place="near Landrum", lat=34.40908, lon=-84.01981, nws="LANG1", wq=True),
    dict(id="02389050", name="Etowah River below GA 53", place="near Dawsonville", lat=34.37944, lon=-84.06472, nws="DWLG1"),
    dict(id="02389150", name="Etowah River at GA 9", place="near Dawsonville", lat=34.35758, lon=-84.11358, nws="DWSG1", wq=True),
    dict(id="02390050", name="Etowah River at Kelly Bridge Rd", place="near Matt", lat=34.35256, lon=-84.20622, nws="BRTG1"),
    dict(id="02391860", name="Etowah River below I-575", place="Canton", lat=34.25083, lon=-84.46917, nws="ECTG1"),
    dict(id="02392000", name="Etowah River at Canton", place="Canton", lat=34.24019, lon=-84.49453, nws="CNNG1"),
    dict(id="02394000", regulated=True, name="Etowah River at Allatoona Dam", place="above Cartersville", lat=34.16297, lon=-84.74108, nws="ETWG1"),
    dict(id="02394670", regulated=True, name="Etowah River at GA 61", place="near Cartersville", lat=34.14272, lon=-84.839, nws="CTVG1"),
    dict(id="02395000", regulated=True, name="Etowah River near Kingston", place="Kingston", lat=34.20931, lon=-84.97875, nws="KGTG1"),
    dict(id="02395980", regulated=True, name="Etowah River at GA 1 Loop", place="near Rome", lat=34.23211, lon=-85.11694, nws="ROEG1"),
]

TRIBUTARIES = [
    dict(id="02388985", name="Russell Creek", place="near Dawsonville", lat=34.39861, lon=-84.05667, wq=True, noflow=True),
    dict(id="02390000", name="Amicalola Creek", place="near Dawsonville", lat=34.42628, lon=-84.21253, nws="DONG1"),
    dict(id="02390140", name="Settingdown Creek", place="near Ball Ground", lat=34.29317, lon=-84.26356),
    dict(id="02391540", name="Sharp Mountain Creek", place="below Ball Ground", lat=34.31089, lon=-84.40347),
    dict(id="02391840", name="Hickory Log Creek", place="near Canton", lat=34.26506, lon=-84.4735),
    dict(id="02392360", name="Shoal Creek", place="near Waleska", lat=34.26333, lon=-84.59544),
    dict(id="02392780", name="Little River", place="near Woodstock", lat=34.1225, lon=-84.50458),
    dict(id="02392975", name="Noonday Creek", place="near Woodstock", lat=34.06833, lon=-84.53556),
    dict(id="02393377", name="Butler Creek", place="near Kennesaw", lat=34.01731, lon=-84.64311),
    dict(id="02393419", name="Allatoona Creek", place="near Acworth", lat=33.99528, lon=-84.69306, nws="MAHG1"),
    dict(id="02394682", name="Richland Creek", place="near Dallas", lat=34.07897, lon=-84.85444, wq=True),
    dict(id="02394820", name="Euharlee Creek", place="Rockmart", lat=33.99747, lon=-85.05369),
    dict(id="02395120", name="Two Run Creek", place="near Kingston", lat=34.24278, lon=-84.88972),
]

LAKE = dict(id="02393500", name="Lake Allatoona", place="near Cartersville", lat=34.16381, lon=-84.72772, nws="CVLG1")

RAIN_ONLY = [dict(id="343535084043901", name="Etowah River at Hightower Church Rd", place="near Dahlonega", lat=34.59306, lon=-84.0775)]

ALL = MAIN_STEM + TRIBUTARIES + [LAKE] + RAIN_ONLY

PARAMS = {
    "00060": dict(key="flow", label="Streamflow", unit="cfs"),
    "00065": dict(key="stage", label="Gage height", unit="ft"),
    "00010": dict(key="temp", label="Water temperature", unit="°C"),
    "00095": dict(key="cond", label="Specific conductance", unit="µS/cm"),
    "63680": dict(key="turb", label="Turbidity", unit="FNU"),
    "00300": dict(key="do", label="Dissolved oxygen", unit="mg/L"),
    "00400": dict(key="ph", label="pH", unit=""),
    "00045": dict(key="rain", label="Rainfall", unit="in"),
    "00062": dict(key="elev", label="Lake elevation", unit="ft"),
}
