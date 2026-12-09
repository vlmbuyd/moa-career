#!/bin/bash
set -euo pipefail
APP=release/mac-arm64/Moa.app
/usr/bin/codesign --force --deep --sign - --identifier page.moa.career "$APP"
/usr/bin/codesign --verify --deep --strict "$APP"
