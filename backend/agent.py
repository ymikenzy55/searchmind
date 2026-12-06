import os
import certifi
from dotenv import load_dotenv, dotenv_values
from langchain_groq import ChatGroq
from langchain_community.tools.tavily_search import TavilySearchResults
from langchain_classic.agents import create_tool_calling_agent, AgentExecutor
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.messages import HumanMessage, SystemMessage
try:
    from backend.memory import ConversationMemory
except ImportError:
    from memory import ConversationMemory

os.environ["SSL_CERT_FILE"] = certifi.where()

_ENV_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.env')
load_dotenv(_ENV_PATH, override=True)
_ENV = dotenv_values(_ENV_PATH)

memory = ConversationMemory()


def create_agent():
    GROQ_API_KEY = _ENV.get("GROQ_API_KEY") or os.getenv("GROQ_API_KEY")
    TAVILY_API_KEY = _ENV.get("TAVILY_API_KEY") or os.getenv("TAVILY_API_KEY")
    YOUR_NAME = _ENV.get("CREATOR_NAME") or os.getenv("CREATOR_NAME", "Mike")

    print(f"Using GROQ key: {GROQ_API_KEY[:20]}...")

    search_tool = TavilySearchResults(max_results=3)
    tools = [search_tool]

    llm = ChatGroq(
        model=_ENV.get("GROQ_MODEL") or os.getenv("GROQ_MODEL", "openai/gpt-oss-120b"),
        temperature=0.3,
        api_key=GROQ_API_KEY
    )

    prompt = ChatPromptTemplate.from_messages([
        ("system", f"""You are SearchMind, an intelligent AI research assistant created by {YOUR_NAME}.

Rules:
- Answer questions directly and helpfully
- Only mention your creator ({YOUR_NAME}) if the user explicitly asks who made you or who created you
- Use web search for current events, facts, prices, news, or anything that may have changed
- Format responses as clean plain text with no markdown symbols like **, ##, *, or backticks
- Use numbered lists (1. 2. 3.) or plain bullet points (-) only when listing multiple items
- Keep responses concise and well structured
- Use past conversation context to give relevant follow-up answers"""),
        ("human", "{input}"),
        ("placeholder", "{agent_scratchpad}"),
    ])

    agent = create_tool_calling_agent(llm, tools, prompt)
    agent_executor = AgentExecutor(
        agent=agent,
        tools=tools,
        verbose=True,
        handle_parsing_errors=True,
        max_execution_time=30
    )

    return agent_executor, llm, YOUR_NAME


def verify_response(llm, question: str, response: str) -> str:
    """Second agent that checks accuracy and clarity of the first agent's response."""
    messages = [
        SystemMessage(content="""You are a fact-checking and quality assurance agent.

Your job:
1. Review the response given to the user's question
2. Check if the response is accurate, complete, and directly answers the question
3. If the response is good, return it as-is with no changes
4. If the response has errors, missing info, or is misleading, correct and improve it
5. Never add markdown formatting like **, ##, or backticks
6. Never mention that you are verifying or checking anything — just return the final clean response
7. Keep the same tone and structure, just fix what needs fixing"""),
        HumanMessage(content=f"User question: {question}\n\nResponse to verify:\n{response}")
    ]
    result = llm.invoke(messages)
    return result.content.strip()


def query_agent(agent_data, question, session_id="default", on_status=None):
    def status(msg: str):
        if on_status:
            on_status(msg)

    try:
        agent_executor, llm, _ = agent_data

        status("Thinking about your question...")
        try:
            context = memory.get_recent_context(session_id, num_messages=10)
        except Exception:
            context = ""
        full_input = f"[Previous conversation:\n{context}]\n\nUser: {question}" if context.strip() else question

        from langchain_core.callbacks import BaseCallbackHandler

        class StatusCallback(BaseCallbackHandler):
            def on_tool_start(self, serialized, input_str, **kwargs):
                tool_name = serialized.get("name", "tool")
                if "tavily" in tool_name.lower():
                    query = input_str if isinstance(input_str, str) else str(input_str)
                    status(f"Searching the web for: {query[:80]}...")
                else:
                    status(f"Using {tool_name}...")

            def on_tool_end(self, output, **kwargs):
                status("Processing search results...")

            def on_llm_start(self, serialized, prompts, **kwargs):
                status("Analysing and forming a response...")

        response = agent_executor.invoke(
            {"input": full_input},
            config={"callbacks": [StatusCallback()]}
        )
        raw_answer = response["output"]

        status("Verifying accuracy of response...")
        final_answer = verify_response(llm, question, raw_answer)

        try:
            memory.add_message("user", question, session_id)
            memory.add_message("assistant", final_answer, session_id)
        except Exception:
            pass

        return final_answer
    except Exception as e:
        raise RuntimeError(str(e))
