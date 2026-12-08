package main

import (
	"bytes"
	"compress/gzip"
	_ "embed"
	"encoding/base64"
	"encoding/binary"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unicode/utf16"
	"unsafe"
)

//go:embed prompter.ps1
var script string

func main() {
	var compressed bytes.Buffer
	writer := gzip.NewWriter(&compressed)
	_, _ = writer.Write([]byte(script))
	_ = writer.Close()
	payload := base64.StdEncoding.EncodeToString(compressed.Bytes())
	bootstrap := "$data=[Convert]::FromBase64String('" + payload + "');" +
		"$zip=[IO.Compression.GZipStream]::new([IO.MemoryStream]::new($data),[IO.Compression.CompressionMode]::Decompress);" +
		"$reader=[IO.StreamReader]::new($zip,[Text.Encoding]::UTF8);" +
		"try{$script=$reader.ReadToEnd()}finally{$reader.Dispose()};&([scriptblock]::Create($script))"
	words := utf16.Encode([]rune(bootstrap))
	data := make([]byte, len(words)*2)
	for i, word := range words {
		binary.LittleEndian.PutUint16(data[i*2:], word)
	}
	command := exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
		"-NoLogo", "-NoProfile", "-STA", "-EncodedCommand", base64.StdEncoding.EncodeToString(data))
	executable, _ := os.Executable()
	command.Env = append(os.Environ(), "BIBLIO_APP_DIR="+filepath.Dir(executable))
	command.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	if err := command.Run(); err != nil {
		message, _ := syscall.UTF16PtrFromString("프로그램을 시작하지 못했습니다.\n" + err.Error())
		title, _ := syscall.UTF16PtrFromString("비블리오 Prompter")
		syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(message)), uintptr(unsafe.Pointer(title)), 16)
	}
}
