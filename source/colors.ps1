$pastels = [ordered]@{
    '민트'='#99DFCA'; '살구'='#FFC797'; '하늘'='#A5CEFF'; '장미'='#F6ABBF'
    '연보라'='#C6B5F5'; '레몬'='#EBDD94'; '연두'='#BBDF9F'; '라일락'='#E0B0E6'
    '청록'='#91D6DC'; '산호'='#FFAF9D'; '수국'='#ADBCF5'; '모래'='#DFC9A9'
}
function Speaker-Key([string]$speaker) {
    ($speaker -replace '\s*\((목소리|음성)\)\s*$','').Trim().Normalize()
}
function Resolve-Color($map,[string]$speaker) {
    $key = Speaker-Key $speaker
    if (!$key) { return $null }
    if (!$map.ContainsKey($key)) {
        $values = @($pastels.Values)
        $hash = 0
        foreach ($ch in $key.ToCharArray()) { $hash = ($hash*31 + [int]$ch) % 65521 }
        $start = $hash % $values.Count
        $chosen = $values[$start]
        for ($i=0; $i -lt $values.Count; $i++) {
            $candidate = $values[($start+$i)%$values.Count]
            if ($map.Values -notcontains $candidate) { $chosen=$candidate; break }
        }
        $map[$key]=$chosen
    }
    return $map[$key]
}
function Read-Colors($map,$items) {
    foreach ($item in $items) {
        if ($item.type -eq '인물 대사' -and $item.speaker -and $item.color -match '^#[0-9A-Fa-f]{6}$') {
            $map[(Speaker-Key $item.speaker)]=$item.color
        }
    }
}
function Set-Colors($map,$items) {
    foreach ($item in $items) {
        if ($item.type -eq '인물 대사' -and $item.speaker) {
            $item | Add-Member -Force -NotePropertyName color -NotePropertyValue (Resolve-Color $map $item.speaker)
        }
    }
}
function Dialogue-Ink([Drawing.Color]$color,[int]$percent=15) {
    $mix=$percent/100.0
    $white=255*(1-$mix)
    [Drawing.Color]::FromArgb([int]($white+$mix*$color.R),[int]($white+$mix*$color.G),[int]($white+$mix*$color.B))
}
function Get-Tint($doc) {
    if ($doc.Tint -ge 10 -and $doc.Tint -le 20) { return [int]$doc.Tint }
    return 15
}
function Find-Cue($points,$position,$direction) {
    if ($direction -gt 0) {
        foreach ($point in $points) { if ($point -gt $position+0.01) { return $point } }
    } else {
        for ($i=$points.Count-1;$i -ge 0;$i--) { if ($points[$i] -lt $position-0.01) { return $points[$i] } }
    }
    return $null
}
function Get-PromptLayout($panel,$g,$doc,$font,$width,$format) {
    $cache=$panel.Tag
    if ($cache -and [object]::ReferenceEquals($cache.Doc,$doc) -and $cache.Width -eq $width -and $cache.FontSize -eq $font.Size -and $cache.Dpi -eq $g.DpiY) { return $cache }
    $blocks=[Collections.Generic.List[object]]::new()
    $marks=[Collections.Generic.List[double]]::new()
    $offset=0.0
    $tint=Get-Tint $doc
    $items=$doc.Items
    if (!$items) {
        $items=foreach ($line in ($doc.Body -split '\r?\n')) { [pscustomobject]@{type='';text=$line} }
    }
    foreach ($item in $items) {
        if ($item.type -eq '인물 대사' -or (!$doc.Items -and $item.text.Trim())) { $marks.Add($offset) }
        $parts=@()
        $ink=[Drawing.Color]::White
        if ($item.type -eq '인물 대사' -and $item.color) {
            $base=[Drawing.ColorTranslator]::FromHtml($item.color)
            $parts+=@{Text=$item.speaker; Ink=$base}
            $ink=Dialogue-Ink $base $tint
            $content=$item.text
        } elseif ($item.speaker) { $content="$($item.speaker): $($item.text)" }
        else { $content=$item.text }
        $parts+=@{Text=$content; Ink=$ink}
        foreach ($part in $parts) {
            $height=$g.MeasureString([string]$part.Text,$font,[int][Math]::Floor($width),$format).Height
            $height=[Math]::Max($height,$font.GetHeight($g))
            $blocks.Add(@{Text=$part.Text; Ink=$part.Ink; Y=$offset; Height=$height})
            $offset+=$height
        }
    }
    $panel.Tag=@{Doc=$doc; Width=$width; FontSize=$font.Size; Dpi=$g.DpiY; Blocks=$blocks; Marks=$marks; Height=$offset}
    return $panel.Tag
}
