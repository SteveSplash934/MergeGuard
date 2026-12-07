from pathlib import Path

PED_DIR = Path(r"C:\Users\iamstevesplash\Documents\MyProjects\thirty_mins_app\MergeGuard\@docs\ped")
OUTPUT_FILE = PED_DIR / "MergeGuard_Complete_PED.md"

# Exact hierarchy from the MergeGuard PED Notion index
ORDERED_PREFIXES = [
    "MergeGuard Product & Engineering Documentation",
    "Project Overview",
    "Product Requirements Doc (PRD)",
    "MVP Definition",
    "Product Design",
    "System Architecture",
    "Technical Specification",
    "Data Design",
    "API Specification",
    "Project Plan",
    "Roadmap",
    "Testing Strategy",
    "Deployment Runbook",
    "Architecture Decisions",
]


def merge_ped_files() -> None:
    md_files = [f for f in PED_DIR.glob("*.md") if f.name != OUTPUT_FILE.name]
    sections: list[str] = []
    matched_files: set[Path] = set()

    for prefix in ORDERED_PREFIXES:
        match = next((f for f in md_files if f.name.startswith(prefix)), None)
        if not match:
            print(f"[WARN] Missing section for prefix: {prefix}")
            continue

        matched_files.add(match)
        content = match.read_text(encoding="utf-8").strip()
        sections.append(content)
        print(f"[OK] Added: {match.name}")

    # Warn if any unexpected .md files were left out
    unmatched = set(md_files) - matched_files
    for extra in sorted(unmatched):
        print(f"[SKIP] Unlisted file: {extra.name}")

    merged_markdown = "\n\n---\n\n".join(sections) + "\n"
    OUTPUT_FILE.write_text(merged_markdown, encoding="utf-8")
    print(f"\nMerged {len(sections)} files -> {OUTPUT_FILE} ({OUTPUT_FILE.stat().st_size:,} bytes)")


if __name__ == "__main__":
    merge_ped_files()