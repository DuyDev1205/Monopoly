@echo off
rem Chay ban app Three.js tren may (khong can cai dat): dung app/dist roi mo trinh duyet.
cd /d "%~dp0app"
node build.mjs || (pause & exit /b 1)
start "" http://localhost:8420/index.html?v=%RANDOM%
python -c "import http.server,functools; H=type('H',(http.server.SimpleHTTPRequestHandler,),{'end_headers':lambda s:(s.send_header('Cache-Control','no-store, must-revalidate'),http.server.SimpleHTTPRequestHandler.end_headers(s))}); http.server.ThreadingHTTPServer(('127.0.0.1',8420),functools.partial(H,directory='dist')).serve_forever()"
