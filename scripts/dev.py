"""Run all three services in one terminal; Ctrl+C stops the owned processes.

Ports default to 8000 (backend), 8001 (voice) and 5173 (web). Override with
BACKEND_PORT, VOICE_PORT and FRONTEND_PORT, e.g. when 8000 is already in use.
Python services auto-reload on code changes; Vite hot-reloads the frontend.
"""
import os
from pathlib import Path
import socket
import subprocess
import time

ROOT = Path(__file__).resolve().parents[1]


def port_free(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        return probe.connect_ex(('127.0.0.1', port)) != 0


def pick_port(name, default):
    if os.getenv(name):
        return int(os.environ[name])
    port = default
    while not port_free(port):
        port += 10
    if port != default:
        print(f'Port {default} is busy; using {port} for {name}.', flush=True)
    return port


def main():
    backend_port = pick_port('BACKEND_PORT', 8000)
    voice_port = pick_port('VOICE_PORT', 8001)
    frontend_port = pick_port('FRONTEND_PORT', 5173)
    children = []
    options = {'creationflags': subprocess.CREATE_NEW_PROCESS_GROUP} if os.name == 'nt' else {}
    local_env = os.environ.copy()
    local_env['APP_ENV'] = 'development'
    local_env['CORS_ORIGINS'] = ','.join(
        f'http://{host}:{port}'
        for host in ('localhost', '127.0.0.1')
        for port in (frontend_port, 5173, 5174)
    )
    try:
        for service, port in [('backend', backend_port), ('ai_notification_service', voice_port)]:
            python = ROOT / service / '.venv' / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python')
            if not python.exists():
                raise RuntimeError('Run scripts/setup.ps1 first (or install both .venv environments).')
            service_env = local_env.copy()
            if service == 'backend':
                service_env['AI_SERVICE_URL'] = f'http://127.0.0.1:{voice_port}'
            else:
                service_env['BACKEND_BASE_URL'] = f'http://127.0.0.1:{backend_port}'
            # Open websockets would otherwise block reloads; watch only source code.
            children.append(subprocess.Popen([str(python), '-m', 'uvicorn', 'app.main:app', '--reload',
                                               '--reload-dir', 'app', '--timeout-graceful-shutdown', '2',
                                               '--host', '127.0.0.1', '--port', str(port)], cwd=ROOT / service,
                                               env=service_env, **options))
        frontend_env = local_env.copy()
        frontend_env['VITE_API_BASE_URL'] = f'http://127.0.0.1:{backend_port}/api'
        frontend_env['VITE_VOICE_BASE_URL'] = f'http://127.0.0.1:{voice_port}'
        vite = ['npm', 'run', 'dev', '--', '--host', '127.0.0.1', '--port', str(frontend_port), '--strictPort']
        children.append(subprocess.Popen(['cmd', '/c', *vite] if os.name == 'nt' else vite,
                                         cwd=ROOT / 'mediconnect-ai', env=frontend_env, **options))
        print(f'Frontend: http://localhost:{frontend_port} | Backend: http://localhost:{backend_port}/docs'
              f' | Voice: http://localhost:{voice_port}/docs', flush=True)
        while all(child.poll() is None for child in children):
            time.sleep(.5)
        raise RuntimeError('A service exited. Check its output above; the other services will stop.')
    except KeyboardInterrupt:
        pass
    finally:
        for child in children:
            if child.poll() is None:
                if os.name == 'nt':
                    subprocess.run(['taskkill', '/PID', str(child.pid), '/T', '/F'],
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                   creationflags=subprocess.CREATE_NO_WINDOW)
                else:
                    child.terminate()
            child.wait(timeout=10)


if __name__ == '__main__':
    main()
