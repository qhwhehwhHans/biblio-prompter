$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$app = '비블리오 Prompter'
$dir = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'BiblioPrompter'
$path = Join-Path $dir 'scripts.json'
$mutex = [Threading.Mutex]::new($false, 'Local\BiblioPrompter')
try { $locked = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $locked = $true }
if (!$locked) {
    [void][Windows.Forms.MessageBox]::Show('이미 실행 중입니다.', $app)
    $mutex.Dispose()
    return
}
try {
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $env:BIBLIO_APP_DIR 'source\colors.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $env:BIBLIO_APP_DIR 'source\import.ps1'))))
$docs = [Collections.ArrayList]::new()
if ([IO.File]::Exists($path)) {
    $loaded = [IO.File]::ReadAllText($path) | ConvertFrom-Json
    foreach ($doc in $loaded) { if ($null -ne $doc) { [void]$docs.Add($doc) } }
} else {
    [void]$docs.Add([pscustomobject]@{Title='연습 대본'; Body="안녕하세요. 비블리오 Prompter입니다.`r`n`r`n오른쪽 화면에서 재생을 눌러 보세요. 읽는 속도에 맞춰 스크롤 속도를 조절할 수 있습니다.`r`n`r`n왼쪽에서 대본을 추가하거나 수정할 수 있습니다.`r`n`r`n보조 모니터를 연결했다면 무대 창을 열고 F 키로 전체 화면을 켜 보세요."})
}
$initialColors=@{}
foreach ($doc in $docs) { Read-Colors $initialColors $doc.Items }
foreach ($doc in $docs) {
    $ownColors=$initialColors.Clone()
    Read-Colors $ownColors $doc.Items
    Set-Colors $ownColors $doc.Items
    Read-Colors $initialColors $doc.Items
}
function Save-Scripts {
    try {
        [void][IO.Directory]::CreateDirectory($dir)
        $tmp = "$path.tmp"
        [IO.File]::WriteAllText($tmp, (ConvertTo-Json -InputObject ($docs.ToArray()) -Depth 4))
        if ([IO.File]::Exists($path)) { [IO.File]::Replace($tmp, $path, [NullString]::Value) }
        else { [IO.File]::Move($tmp, $path) }
        return $true
    } catch {
        [void][Windows.Forms.MessageBox]::Show($form, "대본을 저장하지 못했습니다.`r`n$($_.Exception.Message)", $app)
        return $false
    }
}
function New-Control($kind, $parent, $caption, $dock) {
    $control = New-Object "Windows.Forms.$kind"
    $control.Text = $caption
    $control.Dock = $dock
    if ($parent) { $parent.Controls.Add($control) }
    $control
}
function New-Button($parent, $caption, $action) {
    $b = New-Control Button $parent $caption None
    $b.AutoSize = $true
    $b.Height = 32
    $b.Add_Click($action)
    $b
}
$form = New-Control Form $null $app None
$form.StartPosition = 'CenterScreen'
$form.Size = [Drawing.Size]::new(1120, 700)
$form.MinimumSize = [Drawing.Size]::new(980, 560)
$form.Font = [Drawing.Font]::new('Malgun Gothic', 10)
$form.KeyPreview = $true
$header = New-Control Label $null $app Top
$header.Font = [Drawing.Font]::new('Malgun Gothic', 16, 'Bold')
$header.Height = 60
$header.Padding = [Windows.Forms.Padding]::new(17,12,0,0)
$header.BackColor = [Drawing.Color]::FromArgb(24,43,39)
$header.ForeColor = [Drawing.Color]::White
$left = New-Control Panel $null '' Left
$left.Width = 224
$left.Padding = [Windows.Forms.Padding]::new(12)
$left.BackColor = [Drawing.Color]::FromArgb(233,241,237)
$sideTitle = New-Control Label $null '대본' Top
$sideTitle.Height = 32
$list = New-Control ListBox $left '' Fill
$scriptActions = New-Control FlowLayoutPanel $left '' Bottom
$scriptActions.Height = 118
$left.Controls.Add($sideTitle)
$right = New-Control Panel $form '' Fill
$form.Controls.Add($left)
$form.Controls.Add($header)
$right.Padding = [Windows.Forms.Padding]::new(12)
$view = New-Control Panel $right '' Fill
$view.BackColor = [Drawing.Color]::FromArgb(15,19,18)
$bar = New-Control FlowLayoutPanel $right '' Top
$bar.Height = 43
$options = New-Control FlowLayoutPanel $right '' Bottom
$options.Height = 42
$state = @{ Running=$false; Progress=0.0; Stage=$null; StageView=$null; Full=$false; Bounds=$null; PreviewTravel=0.0; Cue=-1; LoadingColors=$false }
function Edit-Script($idx) {
    if ($idx -ge 0 -and $docs[$idx].Items) { Review-Items $docs[$idx].Title $docs[$idx].Items $idx; return }
    $dialog = New-Control Form $null '대본 편집' None
    $dialog.StartPosition = 'CenterParent'
    $dialog.Size = [Drawing.Size]::new(730,530)
    $dialog.MinimumSize = [Drawing.Size]::new(480,350)
    $dialog.Padding = [Windows.Forms.Padding]::new(12)
    $dialog.Font = $form.Font
    $body = New-Control TextBox $dialog '' Fill
    $body.Multiline = $true
    $body.AcceptsReturn = $true
    $body.ScrollBars = 'Vertical'
    $name = New-Control TextBox $dialog '' Top
    $name.AccessibleName = '대본 제목'
    $body.AccessibleName = '대본 내용'
    $label = New-Control Label $dialog '대본 제목' Top
    $label.Height = 25
    $buttons = New-Control FlowLayoutPanel $dialog '' Bottom
    $buttons.Height = 42
    try {
        if ($idx -ge 0) { $name.Text = $docs[$idx].Title; $body.Text = $docs[$idx].Body }
        $ok = New-Button $buttons '저장' {}
        $ok.DialogResult = 'OK'
        $cancel = New-Button $buttons '취소' {}
        $cancel.DialogResult = 'Cancel'
        $dialog.CancelButton = $cancel
        while ($dialog.ShowDialog($form) -eq 'OK') {
            if (![string]::IsNullOrWhiteSpace($name.Text) -and ![string]::IsNullOrWhiteSpace($body.Text)) {
                $entry = [pscustomobject]@{Title=$name.Text.Trim(); Body=$body.Text}
                if ($idx -ge 0) {
                    $previous = $docs[$idx]
                    $docs[$idx] = $entry
                    if (!(Save-Scripts)) { $docs[$idx] = $previous; continue }
                } else {
                    $newIndex = $docs.Add($entry)
                    if (!(Save-Scripts)) { $docs.RemoveAt($newIndex); continue }
                    $idx = $newIndex
                }
                Refresh-Scripts $idx
                break
            }
            [void][Windows.Forms.MessageBox]::Show($form,'제목과 내용을 입력해 주세요.',$app)
        }
    } finally { $dialog.Dispose() }
}
function Refresh-Scripts($idx) {
    $list.BeginUpdate()
    try {
        $list.Items.Clear()
        foreach ($doc in $docs) { [void]$list.Items.Add([string]$doc.Title) }
        if ($idx -ge 0 -and $idx -lt $docs.Count) { $list.SelectedIndex = $idx }
    } finally { $list.EndUpdate() }
    Reset-Prompt
}
function Redraw {
    $view.Invalidate()
    if ($state.StageView) { $state.StageView.Invalidate() }
}
function Set-Playing($running) {
    $state.Running = $running
    if ($running) { $play.Text = '일시정지' } else { $play.Text = '재생' }
    $clock.Restart()
}
function Reset-Prompt {
    Set-Playing $false
    $state.Progress = 0.0
    $state.Cue=-1
    Redraw
}
function Toggle-Playing {
    if ($list.SelectedIndex -lt 0) { return }
    if (!$state.Running -and $state.Progress -ge 1) { $state.Progress = 0.0 }
    Set-Playing (-not $state.Running)
}
function Paint-Prompt($sender, $e) {
    $g = $e.Graphics
    $w = [single]$sender.ClientSize.Width
    $h = [single]$sender.ClientSize.Height
    if ($w -lt 80 -or $h -lt 60) { return }
    $guide = [single]($h * 0.36)
    $margin = [single]($w * 0.095)
    $width = [single]($w - 2 * $margin)
    $doc = if ($list.SelectedIndex -ge 0) { $docs[$list.SelectedIndex] } else { $null }
    $caption = if ($doc) { $doc.Body } else { '왼쪽에서 대본을 추가해 주세요.' }
    if (!$doc -and $sender -ne $view) { $caption = '' }
    $scale = [Math]::Max(0.50, [Math]::Min(1.8, $w / 800))
    $font = [Drawing.Font]::new('Malgun Gothic', [single]($size.Value * $scale), [Drawing.GraphicsUnit]::Pixel)
    $format = [Drawing.StringFormat]::new()
    $format.Alignment = $alignment.SelectedIndex
    try {
        $line = $font.GetHeight($g)
        $travel = 0.0
        $layout=$null
        if ($doc) {
            $layout=Get-PromptLayout $sender $g $doc $font $width $format
            $travel=[Math]::Max(0,$layout.Height-$line)
        } elseif ($caption.Length) {
            $height = $g.MeasureString($caption, $font, [int][Math]::Floor($width), $format).Height
            $travel = [Math]::Max(0, $height - $line)
        }
        if ($sender -eq $view) { $state.PreviewTravel = $travel }
        if ($sender -ne $view -and ($flipH.Checked -or $flipV.Checked)) {
            $x = if ($flipH.Checked) { $w } else { 0 }
            $y = if ($flipV.Checked) { $h } else { 0 }
            $sx = if ($flipH.Checked) { -1 } else { 1 }
            $sy = if ($flipV.Checked) { -1 } else { 1 }
            $g.TranslateTransform($x,$y)
            $g.ScaleTransform($sx,$sy)
        }
        $g.TextRenderingHint = 'AntiAliasGridFit'
        $g.FillRectangle([Drawing.Brushes]::MediumAquamarine, 0, $guide, 7, 3)
        $g.FillRectangle([Drawing.Brushes]::MediumAquamarine, $w-7, $guide, 7, 3)
        $top = [single]($guide - ($state.Progress * $travel))
        if ($layout) {
            if ($state.Cue -ge 0 -and $state.Cue -lt $layout.Marks.Count) { $top=[single]($guide-$layout.Marks[$state.Cue]) }
            foreach ($block in $layout.Blocks) {
                $y=$top+$block.Y
                if ($y -gt $h) { break }
                if (($y+$block.Height) -lt 0) { continue }
                $box=[Drawing.RectangleF]::new($margin,[single]$y,$width,[single]($block.Height+2))
                $brush=[Drawing.SolidBrush]::new($block.Ink)
                try { $g.DrawString([string]$block.Text,$font,$brush,$box,$format) } finally { $brush.Dispose() }
            }
            return
        }
        $rect = [Drawing.RectangleF]::new($margin, $top, $width, [single]($travel + 2*$line))
        $g.DrawString($caption, $font, [Drawing.Brushes]::White, $rect, $format)
    } finally { $font.Dispose(); $format.Dispose() }
}
function Set-Buffered($panel) {
    $flags = [Reflection.BindingFlags]'Instance,NonPublic'
    $panel.GetType().GetProperty('DoubleBuffered',$flags).SetValue($panel,$true,$null)
}
function Toggle-Full {
    $stage = $state.Stage
    if (!$stage) { return }
    if ($state.Full) {
        $stage.FormBorderStyle = 'Sizable'
        $stage.Bounds = $state.Bounds
    } else {
        $screen = [Windows.Forms.Screen]::FromControl($stage)
        $state.Bounds = $stage.Bounds
        $stage.FormBorderStyle = 'None'
        $stage.Bounds = $screen.Bounds
    }
    $state.Full = !$state.Full
}
function Move-Cue($direction) {
    if ($list.SelectedIndex -lt 0) { return }
    $view.Refresh()
    $layout=$view.Tag
    if (!$layout -or !$layout.Marks.Count -or $state.PreviewTravel -le 0) { return }
    $position=$state.Progress*$state.PreviewTravel
    if ($state.Cue -ge 0 -and $state.Cue -lt $layout.Marks.Count) { $position=$layout.Marks[$state.Cue] }
    $point=Find-Cue $layout.Marks $position $direction
    if ($null -ne $point) {
        $state.Progress=[Math]::Min(1,$point/$state.PreviewTravel)
        $state.Cue=$layout.Marks.IndexOf([double]$point)
        $clock.Restart()
        Redraw
    }
}
function Handle-Keys($sender, $e) {
    switch ($e.KeyCode) {
        Space { Toggle-Playing }
        Home { Reset-Prompt }
        Up { $state.Cue=-1; $state.Progress = [Math]::Max(0,$state.Progress - 45/[Math]::Max(1,$state.PreviewTravel)); Redraw }
        Down { $state.Cue=-1; $state.Progress = [Math]::Min(1,$state.Progress + 45/[Math]::Max(1,$state.PreviewTravel)); Redraw }
        F { if (!$state.Stage) { Open-Stage }; Toggle-Full }
        Escape { if (!$state.Full) { return }; Toggle-Full }
        default { return }
    }
    $e.SuppressKeyPress = $true
}
function Open-Stage {
    if ($state.Stage) { $state.Stage.Activate(); return }
    $stage = New-Control Form $null "$app · 무대" None
    $stage.KeyPreview = $true
    $stage.StartPosition = 'Manual'
    $current = [Windows.Forms.Screen]::FromControl($form)
    $target = [Windows.Forms.Screen]::AllScreens | Where-Object DeviceName -ne $current.DeviceName | Select-Object -First 1
    if (!$target) { $target = $current }
    $area = $target.WorkingArea
    $stage.Bounds = [Drawing.Rectangle]::new($area.Left+20,$area.Top+20,[Math]::Max(300,$area.Width-40),[Math]::Max(220,$area.Height-40))
    $panel = New-Control Panel $stage '' Fill
    $panel.BackColor = $view.BackColor
    Set-Buffered $panel
    $panel.Add_Paint({ param($s,$e) Paint-Prompt $s $e })
    $panel.Add_Resize({ param($s) $s.Invalidate() })
    $stage.Add_KeyDown({ param($s,$e) Handle-Keys $s $e })
    $stage.Add_FormClosed({ $state.Stage = $null; $state.StageView = $null; $state.Full = $false })
    $state.Stage = $stage
    $state.StageView = $panel
    $stage.Show($form)
}
[void](New-Button $scriptActions 'PDF 불러오기' { Import-Pdf })
[void](New-Button $scriptActions '추가' { Edit-Script -1 })
[void](New-Button $scriptActions '수정' { if ($list.SelectedIndex -ge 0) { Edit-Script $list.SelectedIndex } })
[void](New-Button $scriptActions '삭제' {
    $idx = $list.SelectedIndex
    if ($idx -lt 0) { return }
    if ([Windows.Forms.MessageBox]::Show($form, "'$($docs[$idx].Title)' 대본을 삭제할까요?", $app, 'YesNo', 'Question') -ne 'Yes') { return }
    $old = $docs[$idx]
    $docs.RemoveAt($idx)
    if (Save-Scripts) { Refresh-Scripts ([Math]::Min($idx,$docs.Count-1)) }
    else { $docs.Insert($idx,$old) }
})
$play = New-Button $bar '재생' { Toggle-Playing }
$play.BackColor = [Drawing.Color]::PaleGreen
[void](New-Button $bar '처음으로' { Reset-Prompt })
[void](New-Button $bar '무대 창 열기' { Open-Stage })
$keys = New-Control Label $bar 'Space 재생    ←→ 대사    ↑↓ 스크롤    F 전체 화면' None
$keys.AutoSize = $true
$keys.Padding = [Windows.Forms.Padding]::new(8,10,0,0)
function Add-Number($caption,$min,$max,$value) {
    $label = New-Control Label $options $caption None
    $label.AutoSize = $true
    $label.Padding = [Windows.Forms.Padding]::new(2,6,0,0)
    $number = New-Control NumericUpDown $options '' None
    $number.Minimum = $min
    $number.Maximum = $max
    $number.Value = $value
    $number.Width = 60
    $number.Add_ValueChanged({ Redraw })
    $number
}
$speed = Add-Number '속도 (px/초)' 10 500 55
$size = Add-Number '글자 크기' 20 110 48
$alignment = New-Control ComboBox $options '' None
$alignment.DropDownStyle = 'DropDownList'
$alignment.Width = 110
$alignment.Items.AddRange(@('왼쪽 정렬','가운데 정렬','오른쪽 정렬'))
$alignment.SelectedIndex = 0
$alignment.Add_SelectedIndexChanged({ Redraw })
$flipH = New-Control CheckBox $options '무대 좌우 반전' None
$flipV = New-Control CheckBox $options '무대 상하 반전' None
foreach ($flip in @($flipH,$flipV)) { $flip.AutoSize = $true; $flip.Add_CheckedChanged({ Redraw }) }
$colorPanel=New-Control FlowLayoutPanel $right '' Top
$colorPanel.Height=40
$colorLabel=New-Control Label $colorPanel '인물 색상' None
$colorLabel.AutoSize=$true
$person=New-Control ComboBox $colorPanel '' None
$person.DropDownStyle='DropDownList'
$shadeBox=New-Control ComboBox $colorPanel '' None
$shadeBox.DropDownStyle='DropDownList'
$shadeBox.Items.AddRange([object[]]@($pastels.Keys))
$tintLabel=New-Control Label $colorPanel '대사 농도 (%)' None
$tintLabel.AutoSize=$true
$tintBox=New-Control NumericUpDown $colorPanel '' None
$tintBox.Minimum=10
$tintBox.Maximum=20
$tintBox.Width=54
function Show-SelectedColor {
    if (!$person.SelectedItem -or $list.SelectedIndex -lt 0) { return }
    $map=@{}
    Read-Colors $map $docs[$list.SelectedIndex].Items
    $hex=$map[[string]$person.SelectedItem]
    foreach ($shade in $pastels.Keys) {
        if ($pastels[$shade] -eq $hex) { $shadeBox.SelectedItem=$shade; break }
    }
    if ($hex) { $shadeBox.BackColor=[Drawing.ColorTranslator]::FromHtml($hex) }
}
function Refresh-Colors {
    $state.LoadingColors=$true
    try {
        $person.Items.Clear()
        $shadeBox.SelectedIndex=-1
        if ($list.SelectedIndex -ge 0) {
            $doc=$docs[$list.SelectedIndex]
            $map=@{}
            Read-Colors $map $doc.Items
            foreach ($key in ($map.Keys | Sort-Object)) { [void]$person.Items.Add($key) }
            $tintBox.Value=Get-Tint $doc
        }
        $colorPanel.Enabled=$person.Items.Count -gt 0
        if ($colorPanel.Enabled) { $person.SelectedIndex=0 }
    } finally { $state.LoadingColors=$false }
}
function Save-PanelColor {
    if ($state.LoadingColors -or !$person.SelectedItem -or !$shadeBox.SelectedItem) { return }
    $idx=$list.SelectedIndex
    $old=$docs[$idx]
    $copy=($old | ConvertTo-Json -Depth 6 | ConvertFrom-Json)
    $map=@{}
    Read-Colors $map $copy.Items
    $map[[string]$person.SelectedItem]=$pastels[[string]$shadeBox.SelectedItem]
    Set-Colors $map $copy.Items
    $copy | Add-Member -Force -NotePropertyName Tint -NotePropertyValue ([int]$tintBox.Value)
    $docs[$idx]=$copy
    if (!(Save-Scripts)) { $docs[$idx]=$old; Refresh-Colors; return }
    Show-SelectedColor
    Redraw
}
$person.Add_SelectedIndexChanged({ Show-SelectedColor })
$shadeBox.Add_SelectionChangeCommitted({ Save-PanelColor })
$tintBox.Add_ValueChanged({ Save-PanelColor })
$clock = [Diagnostics.Stopwatch]::StartNew()
$timer = [Windows.Forms.Timer]::new()
$timer.Interval = 16
$timer.Add_Tick({
    if (!$state.Running) { return }
    $state.Cue=-1
    $delta = [Math]::Min(0.10,$clock.Elapsed.TotalSeconds)
    $clock.Restart()
    $state.Progress = [Math]::Min(1,$state.Progress + $delta*[double]$speed.Value/[Math]::Max(1,$state.PreviewTravel))
    if ($state.Progress -ge 1) { Set-Playing $false }
    Redraw
})
Set-Buffered $view
$view.Add_Paint({ param($s,$e) Paint-Prompt $s $e })
$view.Add_Resize({ Redraw })
$list.Add_SelectedIndexChanged({ Reset-Prompt; Refresh-Colors })
$list.Add_DoubleClick({ if ($list.SelectedIndex -ge 0) { Edit-Script $list.SelectedIndex } })
$form.Add_KeyDown({ param($s,$e) Handle-Keys $s $e })
Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @'
using System;
using System.Windows.Forms;
public sealed class PromptArrowKeys : IMessageFilter {
    public Form Operator;
    public Func<Form,bool> IsStage;
    public Action<int> Move;
    public bool PreFilterMessage(ref Message msg) {
        if (msg.Msg != 0x100 || Control.ModifierKeys != Keys.None) return false;
        Keys key=(Keys)msg.WParam.ToInt32();
        if (key != Keys.Left && key != Keys.Right) return false;
        Form active=Form.ActiveForm;
        if (active == null || (active != Operator && !IsStage(active))) return false;
        var combo=active.ActiveControl as ComboBox;
        if (combo != null && combo.DroppedDown) return false;
        Move(key == Keys.Right ? 1 : -1);
        return true;
    }
}
'@
$arrows=[PromptArrowKeys]::new()
$arrows.Operator=$form
$arrows.IsStage={ param($window) return $window -eq $state.Stage }
$arrows.Move={ param($direction) Move-Cue $direction }
[Windows.Forms.Application]::AddMessageFilter($arrows)
Refresh-Scripts 0
$timer.Start()
try { [Windows.Forms.Application]::Run($form) }
finally { [Windows.Forms.Application]::RemoveMessageFilter($arrows); $timer.Dispose(); $form.Dispose() }
} catch {
    [void][Windows.Forms.MessageBox]::Show($_.Exception.Message,$app)
    exit 1
} finally {
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
