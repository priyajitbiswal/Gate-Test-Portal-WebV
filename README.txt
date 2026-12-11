GATE Practice Portal - web version
==================================

Use this version if the installer (GATEPortal-Setup.exe) is blocked on your PC,
for example by "Smart App Control". It is the same portal with the same tests,
answer keys, solutions and calculator; it opens in your web browser instead of
its own window.


ONE-TIME SETUP
--------------
1. Install Python 3.9 or newer from  https://www.python.org/downloads/
   During installation, tick the box "Add python.exe to PATH".

2. Double-click  "Start GATE Portal.bat".
   The first start sets things up (about a minute, needs internet once).


EVERY TIME
----------
Double-click "Start GATE Portal.bat". The portal opens in your browser.
Keep the black window open while you practise; close it to stop the portal.

If the browser does not open by itself, copy the address shown in the black
window (it looks like  http://127.0.0.1:47124/ ) into your browser.


IF THE .BAT FILE IS BLOCKED
---------------------------
Open a Command Prompt in this folder (type "cmd" in the folder's address bar
and press Enter), then run:

    python -m venv .venv
    .venv\Scripts\python -m pip install -r requirements.txt
    .venv\Scripts\python run.py

Next time only the last line is needed.


YOUR DATA
---------
Your test history is saved in  portal.db  in this folder. To keep it when you
move to a new copy of the portal, copy portal.db into the new folder.


SAFETY
------
The portal runs only on your own computer. It does not connect to the internet,
and other computers and websites cannot reach it.
