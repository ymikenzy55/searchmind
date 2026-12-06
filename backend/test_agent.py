import sys, os, traceback
sys.stdout.write("start\n")
sys.stdout.flush()

from dotenv import dotenv_values
v = dotenv_values(".env")
os.environ.update(v)

try:
    from agent import create_agent, query_agent
    sys.stdout.write("imported OK\n")
    sys.stdout.flush()

    agent = create_agent()
    sys.stdout.write("agent created\n")
    sys.stdout.flush()

    def on_status(msg):
        sys.stdout.write(f"STATUS: {msg}\n")
        sys.stdout.flush()

    result = query_agent(agent, "what is 2+2", "test_session", on_status)
    sys.stdout.write(f"RESULT: {str(result)[:200]}\n")
    sys.stdout.flush()

except Exception:
    sys.stdout.write("ERROR:\n")
    sys.stdout.write(traceback.format_exc())
    sys.stdout.flush()
