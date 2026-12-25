// Command packages prints the code bytes of each Go package in a Mach-O binary, largest first,
// from its function table, which a stripped binary keeps.
package main

import (
	"debug/gosym"
	"debug/macho"
	"fmt"
	"os"
	"sort"
	"strings"
)

func main() {
	file, err := macho.Open(os.Args[1])
	if err != nil {
		os.Exit(1)
	}
	table, text := file.Section("__gopclntab"), file.Section("__text")
	if table == nil || text == nil {
		return
	}
	data, err := table.Data()
	if err != nil {
		os.Exit(1)
	}
	symbols, err := gosym.NewTable(nil, gosym.NewLineTable(data, text.Addr))
	if err != nil {
		os.Exit(1)
	}
	bytes := map[string]uint64{}
	for _, f := range symbols.Funcs {
		name := f.Name
		if cut := strings.IndexByte(name, '['); cut >= 0 {
			name = name[:cut]
		}
		slash := strings.LastIndexByte(name, '/') + 1
		if dot := strings.IndexByte(name[slash:], '.'); dot >= 0 {
			name = name[:slash+dot]
		}
		bytes[name] += f.End - f.Entry
	}
	names := make([]string, 0, len(bytes))
	for name := range bytes {
		names = append(names, name)
	}
	sort.Slice(names, func(i, j int) bool { return bytes[names[i]] > bytes[names[j]] })
	for _, name := range names {
		fmt.Printf("%s\t%d\n", name, bytes[name])
	}
}
