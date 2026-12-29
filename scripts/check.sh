set -eu
export PYTHONDONTWRITEBYTECODE=1
node --check custom_components/pv_optimizer/frontend/pv-optimierer.js
python tests/run.py
python tests/db4.py
python tests/day473.py
python tests/db440.py
python tests/history450.py
python tests/test460.py
node tests/view460.cjs
node tests/motion.cjs
python tests/release.py
