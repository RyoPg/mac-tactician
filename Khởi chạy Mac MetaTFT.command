#!/usr/bin/env bash
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
echo "Đang khởi động Mac MetaTFT (App + Overlay + Tự động cập nhật Meta)..."
npm run start:mac
