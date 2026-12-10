import json
from typing import TypedDict

from langchain_core.messages import HumanMessage, SystemMessage
from langchain_openai import ChatOpenAI
from langgraph.graph import END, START, StateGraph

from app.config import Settings
from app.schemas import CvAnalysis, CvEvaluationInput


class EvaluationState(TypedDict, total=False):
    request: CvEvaluationInput
    cv_text: str
    analysis: CvAnalysis


def build_cv_evaluation_graph(settings: Settings):
    model = ChatOpenAI(
        model=settings.openai_model,
        api_key=settings.openai_api_key,
        temperature=0.15,
    ).with_structured_output(CvAnalysis)

    def analyze_cv(state: EvaluationState) -> EvaluationState:
        request = state["request"]
        criteria = request.evaluation_criteria.model_dump() if request.evaluation_criteria else None
        candidate = request.candidate.model_dump() if request.candidate else None

        messages = [
            SystemMessage(
                content=(
                    "You evaluate candidates for hiring teams. Return fair, evidence-based structured data only. "
                    "Do not use protected-class information. Score from 0 to 100. If evidence is missing, lower confidence "
                    "and explain the gap in shortlist_reason or reject_reason."
                )
            ),
            HumanMessage(
                content=(
                    "Project:\n"
                    f"{json.dumps(request.project.model_dump(), indent=2)}\n\n"
                    "Existing candidate context, if any:\n"
                    f"{json.dumps(candidate, indent=2)}\n\n"
                    "Evaluation criteria, if any:\n"
                    f"{json.dumps(criteria, indent=2)}\n\n"
                    "CV text:\n"
                    f"{state.get('cv_text', '')[:45000]}"
                )
            ),
        ]

        analysis = model.invoke(messages)
        return {"analysis": analysis}

    graph = StateGraph(EvaluationState)
    graph.add_node("analyze_cv", analyze_cv)
    graph.add_edge(START, "analyze_cv")
    graph.add_edge("analyze_cv", END)
    return graph.compile()
