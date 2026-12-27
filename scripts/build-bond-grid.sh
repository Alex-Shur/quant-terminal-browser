#!/bin/sh
# Optional maintainer task. The static app ships the resulting modules.
set -eu
dest="$(cd "$(dirname "$0")/../public/vendor" && pwd)"
work="$(mktemp -d)"
cd "$work"
npm install --ignore-scripts --no-audit --no-fund datatables.net@3.1.8 datatables.net-colreorder@3.1.3 datatables.net-scroller@3.1.1 datatables.net-columncontrol@2.1.3 datatables.net-columncontrol-dt@2.1.3 datatables.net-buttons@4.1.4 jszip@3.10.2 esbuild@0.28.2
cat > grid.js <<'JS'
import DataTable from 'datatables.net';
import 'datatables.net-colreorder';
import 'datatables.net-scroller';
import 'datatables.net-buttons';
import "datatables.net-columncontrol";
export default DataTable;
JS
echo "export {default} from 'jszip/dist/jszip.min.js';" > zip.js
node_modules/.bin/esbuild grid.js zip.js --bundle --format=esm --minify --outdir="$dest/bond-grid"
cp node_modules/datatables.net-columncontrol-dt/css/columnControl.dataTables.min.css "$dest/bond-grid/columnControl.css"
{
  for package in datatables.net datatables.net-colreorder datatables.net-scroller datatables.net-buttons datatables.net-columncontrol datatables.net-columncontrol-dt; do
    echo "$package"
    cat "node_modules/$package/License.txt"
  done
  head -25 node_modules/jszip/LICENSE.markdown
  cat node_modules/pako/LICENSE
} > "$dest/bond-grid/LICENSE.txt"
