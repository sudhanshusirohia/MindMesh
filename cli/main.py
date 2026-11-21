"""MindMesh CLI — run a multi-agent debate directly in your terminal."""
from __future__ import annotations

import asyncio
import sys
from pathlib import Path

import typer
from rich.console import Console
from rich.live import Live
from rich.markdown import Markdown
from rich.panel import Panel
from rich.progress import Progress, SpinnerColumn, TextColumn
from rich.rule import Rule
from rich.table import Table
from rich.text import Text

# Allow running from repo root without installing
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from backend.agents.claude import ClaudeAgent
from backend.agents.chatgpt import ChatGPTAgent
from backend.agents.gemini import GeminiAgent
from backend.debate.orchestrator import DebateOrchestrator
from backend.debate.synthesizer import Synthesizer
from backend.models import FinalReport, RoundResult

app = typer.Typer(help="MindMesh — multi-agent AI debate in your terminal")
console = Console()

AGENT_STYLES = {
    "claude": ("#a78bfa", "Claude"),
    "chatgpt": ("#34d399", "ChatGPT"),
    "gemini": ("#60a5fa", "Gemini"),
}


def _render_round(rr: RoundResult) -> None:
    console.print(Rule(f"[bold]Round {rr.round}[/bold]", style="dim"))
    for resp in rr.responses:
        color, label = AGENT_STYLES.get(resp.agent.value, ("#e2e8f0", resp.agent.value))
        panel = Panel(
            resp.content,
            title=f"[bold {color}]{label}[/bold {color}]",
            border_style=color,
            padding=(0, 1),
        )
        console.print(panel)


def _render_final_report(report: FinalReport) -> None:
    console.print()
    console.rule("[bold #c4b5fd]Synthesis Report[/bold #c4b5fd]")

    # Agent summaries
    table = Table(show_header=True, header_style="bold #94a3b8", box=None, padding=(0, 1))
    table.add_column("Agent", style="bold", min_width=10)
    table.add_column("Stance")
    table.add_column("Key Points")
    for s in report.agent_summaries:
        color, label = AGENT_STYLES.get(s.agent.value, ("#e2e8f0", s.agent.value))
        key_pts = "\n".join(f"• {p}" for p in s.key_points)
        table.add_row(f"[{color}]{label}[/{color}]", s.stance, key_pts)
    console.print(table)
    console.print()

    if report.agreements:
        console.print("[bold #34d399]Where they agree[/bold #34d399]")
        for a in report.agreements:
            console.print(f"  [dim]•[/dim] {a}")
        console.print()

    if report.disagreements:
        console.print("[bold #f87171]Key disagreements[/bold #f87171]")
        for d in report.disagreements:
            console.print(f"  [dim]•[/dim] {d}")
        console.print()

    console.print("[bold]Final Recommendation[/bold]")
    console.print(
        Panel(report.recommendation, border_style="#7c3aed", padding=(0, 1))
    )


async def _run(topic: str, rounds: int) -> None:
    console.print()
    console.print(
        Panel(
            Text(topic, style="bold #e2e8f0"),
            title="[bold #a78bfa]MindMesh Debate[/bold #a78bfa]",
            subtitle=f"[dim]{rounds} round{'s' if rounds != 1 else ''}[/dim]",
            border_style="#7c3aed",
        )
    )
    console.print()

    agents = [ClaudeAgent(), ChatGPTAgent(), GeminiAgent()]
    orchestrator = DebateOrchestrator(agents)
    synthesizer = Synthesizer()
    prior_rounds: list[RoundResult] = []

    with Progress(
        SpinnerColumn(),
        TextColumn("[progress.description]{task.description}"),
        console=console,
        transient=True,
    ) as progress:
        for round_num in range(1, rounds + 1):
            task = progress.add_task(f"Round {round_num} — agents thinking...", total=None)

            from backend.models import AgentResponse, AgentName
            tasks = [agent.respond(topic, round_num, prior_rounds) for agent in agents]
            responses = await asyncio.gather(*tasks)

            progress.remove_task(task)

            rr = RoundResult(round=round_num, responses=list(responses))
            prior_rounds.append(rr)
            _render_round(rr)

        synth_task = progress.add_task("Synthesizing final report...", total=None)
        report = await synthesizer.synthesize(topic, prior_rounds)
        progress.remove_task(synth_task)

    _render_final_report(report)
    console.print()


@app.command()
def main(
    topic: str = typer.Argument(..., help="The debate topic"),
    rounds: int = typer.Option(3, "--rounds", "-r", help="Number of debate rounds (1-5)", min=1, max=5),
) -> None:
    """Start a multi-agent debate between Claude, ChatGPT, and Gemini."""
    asyncio.run(_run(topic, rounds))


if __name__ == "__main__":
    app()
