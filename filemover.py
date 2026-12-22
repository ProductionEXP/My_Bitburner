"""Copies the newest version folder into another folder, and keeps copying files as you edit them.

    python filemover.py <destination folder>

It never deletes anything from the destination. Press Ctrl+C to stop.
"""

import filecmp
import re
import shutil
import sys
import time
from pathlib import Path


def find_newest_version(repository: Path) -> Path:
    """The folder with the highest version number, for example "V5 - Dev Branch"."""
    versions = [(int(match[1]), folder) for folder in repository.iterdir()
                if folder.is_dir() and (match := re.match(r"V(\d+)", folder.name))]
    if not versions:
        sys.exit(f"There is no version folder, such as V5, in {repository}.")
    return max(versions)[1]


def copy_changes(source: Path, destination: Path) -> None:
    for file in source.rglob("*"):
        if not file.is_file():
            continue
        target = destination / file.relative_to(source)
        try:
            if target.exists() and filecmp.cmp(file, target, shallow=False):
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(file, target)
        except OSError as error:
            # An editor can hold a file for a moment while it saves. The next pass tries again.
            print(f"Skipped {file.name}: {error}")
        else:
            print(f"Copied {file.relative_to(source)}")


def main() -> None:
    answer = sys.argv[1] if len(sys.argv) > 1 else input("Destination folder: ")
    if not answer.strip():
        sys.exit("No destination folder given.")
    source = find_newest_version(Path(__file__).resolve().parent)
    destination = Path(answer.strip().strip('"')).expanduser().resolve()
    if destination == source or source in destination.parents:
        sys.exit("The destination cannot be inside the folder that is being copied.")

    print(f"Copying {source} to {destination}. Press Ctrl+C to stop.")
    try:
        while True:
            copy_changes(source, destination)
            time.sleep(1)
    except KeyboardInterrupt:
        print("Stopped.")


if __name__ == "__main__":
    main()
