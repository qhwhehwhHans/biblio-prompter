function Convert-PdfPages([string[]]$pages) {
    $scene = '^(?:프롤로그|에필로그|(?:제\s*)?\d+\s*[장막]|장면\s*\d+)(?:$|[.．:：\s-])'
    $speakerPattern = '^([\p{L}][\p{L}\p{N} ·_-]{0,24}(?:\s*\([^():]{1,16}\))?)\s*[:：]\s*(.*)$'
    $rows = [Collections.Generic.List[string]]::new()
    $firstLines = @{}
    foreach ($page in $pages) {
        $first = ($page.Trim() -split '\r?\n')[0].Trim()
        if ($first) { $firstLines[$first]++ }
    }
    foreach ($page in $pages) {
        $lines = $page.Trim() -split '\r?\n'
        for ($i=0; $i -lt $lines.Count; $i++) {
            $line = $lines[$i].TrimStart()
            if ($line -match '^\s*-\s*\d+\s*-\s*$') { continue }
            if ($i -eq 0 -and $firstLines[$line.Trim()] -gt 1 -and $line -notmatch $scene -and $line -notmatch '[:：(（]') {
                # Keep one copy of the running title.
                if ($rows.Contains($line)) { continue }
            }
            if ($line.Trim()) { $rows.Add($line) }
        }
    }
    $inPlay = !($rows -match $scene)
    $blocks = [Collections.ArrayList]::new()
    $current = $null
    foreach ($line in $rows) {
        $trim = $line.Trim()
        $kind = '그외'
        $name = ''
        $value = $line
        if ($trim -match $scene) { $kind='장면 제목'; $inPlay=$true }
        elseif ($trim -match '^(드라마 후 나눔 질문|나눔 질문|등장인물|무대 구성)(?:$|\s*[:：])') { $inPlay=$false }
        elseif ($inPlay -and $trim -match $speakerPattern) {
            $name=$Matches[1].Trim()
            $value=($line -split '[:：]',2)[1].TrimStart()
            $kind='인물 대사'
        } elseif ($inPlay -and $current -and $current.Kind -ne '장면 제목' -and
            ($current.Depth -gt 0 -or ($trim -notmatch '^[（(“"]' -and $current.Kind -eq '인물 대사'))) {
            $current.Value += $line
            $current.Depth += ([regex]::Matches($line,'[（(]').Count - [regex]::Matches($line,'[）)]').Count)
            continue
        }
        $current = [pscustomobject]@{Kind=$kind; Name=$name; Value=$value; Depth=([regex]::Matches($value,'[（(]').Count - [regex]::Matches($value,'[）)]').Count)}
        [void]$blocks.Add($current)
    }
    foreach ($block in $blocks) {
        if ($block.Kind -eq '인물 대사') {
            $parts = [regex]::Split($block.Value,'([（(][^()（）]*[）)])')
            foreach ($part in $parts) {
                if (!$part.Trim()) { continue }
                $type = if ($part -match '^\s*[（(]') { '그외' } else { '인물 대사' }
                [pscustomobject]@{type=$type; speaker=$block.Name; text=$part.Trim()}
            }
        } else {
            [pscustomobject]@{type=$block.Kind; speaker=''; text=$block.Value.Trim()}
        }
    }
}

function Review-Items($title, $items, $idx) {
    $colors=@{}
    foreach ($existing in $docs) { Read-Colors $colors $existing.Items }
    Read-Colors $colors $items
    $window = New-Control Form $null '대본 분류 확인' None
    $window.Size = [Drawing.Size]::new(940,680)
    $window.MinimumSize = [Drawing.Size]::new(620,410)
    $window.Font = $form.Font
    $window.StartPosition = 'CenterParent'
    $window.Padding = [Windows.Forms.Padding]::new(10)
    try {
        $grid = New-Control DataGridView $window '' Fill
        $grid.AutoSizeRowsMode = 'AllCells'
        $grid.DefaultCellStyle.WrapMode = 'True'
        $grid.EditMode = 'EditOnEnter'
        $column = [Windows.Forms.DataGridViewComboBoxColumn]::new()
        $column.HeaderText = '구분'
        $column.Items.AddRange(@('장면 제목','인물 대사','그외'))
        [void]$grid.Columns.Add($column)
        [void]$grid.Columns.Add('speaker','인물')
        [void]$grid.Columns.Add('text','내용')
        $grid.Columns[2].AutoSizeMode = 'Fill'
        foreach ($col in $grid.Columns) { $col.SortMode='NotSortable' }
        foreach ($item in $items) { [void]$grid.Rows.Add([object[]]@($item.type,$item.speaker,$item.text)) }
        $grid.Add_CellFormatting({
            param($sender,$event)
            if ($event.ColumnIndex -ne 1 -or $event.RowIndex -lt 0) { return }
            $r=$sender.Rows[$event.RowIndex]
            if ($r.Cells[0].Value -eq '인물 대사' -and $event.Value) {
                $bg=[Drawing.ColorTranslator]::FromHtml((Resolve-Color $colors ([string]$event.Value)))
                $event.CellStyle.BackColor=$bg
                $event.CellStyle.ForeColor=[Drawing.Color]::Black
            }
        })
        $name = New-Control TextBox $window $title Top
        $label = New-Control Label $window '대본 제목' Top
        $footer = New-Control FlowLayoutPanel $window '' Bottom
        $footer.Height = 40
        $paletteMenu=[Windows.Forms.ContextMenuStrip]::new()
        foreach ($shade in $pastels.Keys) {
            $choice=$paletteMenu.Items.Add($shade)
            $choice.Tag=$pastels[$shade]
            $choice.BackColor=[Drawing.ColorTranslator]::FromHtml($choice.Tag)
        }
        $paletteMenu.Add_ItemClicked({
            param($sender,$event)
            $colors[$sender.Tag]=$event.ClickedItem.Tag
            $grid.Invalidate()
        })
        $choose=New-Button $footer '선택 인물 색상' {
            [void]$grid.EndEdit()
            $r=$grid.CurrentRow
            if (!$r -or $r.Cells[0].Value -ne '인물 대사' -or !$r.Cells[1].Value) {
                [void][Windows.Forms.MessageBox]::Show('색을 바꿀 인물의 대사 행을 선택하세요.'); return
            }
            $paletteMenu.Tag=Speaker-Key ([string]$r.Cells[1].Value)
            $paletteMenu.Show($choose,0,$choose.Height)
        }
        $ok = New-Button $footer '대본 저장' {}
        $ok.DialogResult='OK'
        $cancel = New-Button $footer '취소' {}
        $cancel.DialogResult='Cancel'
        $window.CancelButton=$cancel
        while ($window.ShowDialog($form) -eq 'OK') {
            [void]$grid.EndEdit()
            $edited = @(
                foreach ($row in $grid.Rows) {
                    $value = ([string]$row.Cells[2].Value).Trim()
                    if ($row.IsNewRow -or !$value) { continue }
                    $type = [string]$row.Cells[0].Value
                    if (!$type) { $type='그외' }
                    [pscustomobject]@{type=$type; speaker=([string]$row.Cells[1].Value).Trim(); text=$value}
                }
            )
            if (!$name.Text.Trim() -or !$edited.Count) {
                [void][Windows.Forms.MessageBox]::Show('제목과 내용을 입력해 주세요.'); continue
            }
            Set-Colors $colors $edited
            $lines = foreach ($item in $edited) {
                if ($item.speaker) { "$($item.speaker): $($item.text)" } else { $item.text }
            }
            $entry=[pscustomobject]@{Title=$name.Text.Trim(); Body=($lines -join "`r`n"); Items=$edited}
            if ($idx -ge 0 -and $docs[$idx].Tint) { $entry | Add-Member -NotePropertyName Tint -NotePropertyValue $docs[$idx].Tint }
            if ($idx -lt 0) {
                $newIndex=$docs.Add($entry)
                if (!(Save-Scripts)) { $docs.RemoveAt($newIndex); continue }
                Refresh-Scripts $newIndex
            } else {
                $old=$docs[$idx]; $docs[$idx]=$entry
                if (!(Save-Scripts)) { $docs[$idx]=$old; continue }
                Refresh-Scripts $idx
            }
            break
        }
    } finally { if ($paletteMenu) { $paletteMenu.Dispose() }; $window.Dispose() }
}

function Import-Pdf {
    $picker=[Windows.Forms.OpenFileDialog]::new()
    $picker.Filter='PDF 대본 (*.pdf)|*.pdf'
    try {
        if ($picker.ShowDialog($form) -ne 'OK') { return }
        Set-Playing $false
        $form.UseWaitCursor=$true
        try {
            if (!('PdfText' -as [type])) {
                Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $env:BIBLIO_APP_DIR 'source\PdfText.cs')))
            }
            if (!$script:pdfHandle) {
                $script:pdfHandle=[PdfText]::LoadLibrary((Join-Path $env:BIBLIO_APP_DIR 'runtime\pdfium.dll'))
                if ($script:pdfHandle -eq [IntPtr]::Zero) { $script:pdfHandle=$null; throw 'PDF 읽기 모듈을 열 수 없습니다. ZIP 전체를 압축 해제해 주세요.' }
            }
            $pages=[PdfText]::Read([IO.File]::ReadAllBytes($picker.FileName))
            $items=@(Convert-PdfPages $pages)
            if (!$items.Count) { throw '읽을 수 있는 텍스트가 없습니다. 문자 인식(OCR)된 PDF를 선택해 주세요.' }
            if (@($pages | Where-Object { !($_.Trim()) }).Count) {
                [void][Windows.Forms.MessageBox]::Show('텍스트가 없는 페이지가 있습니다. 미리보기에서 누락된 내용을 확인해 주세요.')
            }
        } finally { $form.UseWaitCursor=$false }
        Review-Items ([IO.Path]::GetFileNameWithoutExtension($picker.FileName)) $items -1
    } catch { [void][Windows.Forms.MessageBox]::Show($form,$_.Exception.Message,'PDF 불러오기') }
    finally { $picker.Dispose() }
}
