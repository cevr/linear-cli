// Loaded into a native build (DYLD_INSERT_LIBRARIES), it writes "ALLOCATIONS BYTES" at the
// program's exit into the file HEAP_FILE names: what the native runtime counted itself, over all
// of its threads. BYTES is the memory its heap has mapped. The counters are in one block a thread,
// on a list whose head is a variable of the program. A build keeps no names, so the head is found
// by its shape: a pointer to a block, and a block's first word is its own address. The layout is
// the header of the Ergo that made the build:
//   cc -dynamiclib -I ERGO/compiler/nativert -o heap.dylib heap.c
#include "ergo_os.h"
#include <fcntl.h>
#include <mach-o/dyld.h>
#include <mach-o/getsect.h>
#include <mach/mach.h>
#include <mach/mach_vm.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static int read_at(uint64_t from, void *to, size_t size) {
  mach_vm_size_t got = 0;
  return mach_vm_read_overwrite(mach_task_self(), from, size, (mach_vm_address_t)to, &got) == 0 &&
         got == size;
}

static void count(void) {
  const char *file = getenv("HEAP_FILE");
  if (file == NULL) return;
  uint32_t program = 0; // an inserted library may come before it
  while (_dyld_get_image_header(program)->filetype != MH_EXECUTE) program++;
  const struct mach_header_64 *image =
      (const struct mach_header_64 *)_dyld_get_image_header(program);
  uint64_t most = 0, allocs = 0, mapped = 0;
  const struct load_command *command = (const struct load_command *)(image + 1);
  for (uint32_t c = 0; c < image->ncmds; c++) {
    const struct segment_command_64 *segment = (const struct segment_command_64 *)command;
    command = (const struct load_command *)((const char *)command + command->cmdsize);
    if (segment->cmd != LC_SEGMENT_64 || strcmp(segment->segname, "__DATA") != 0) continue;
    uint64_t start = segment->vmaddr + (uint64_t)_dyld_get_image_vmaddr_slide(program);
    for (uint64_t at = start; at + 8 <= start + segment->vmsize; at += 8) {
      uint64_t head = *(uint64_t *)at, self = 0, threads = 0, all = 0, bytes = 0;
      if (head < 4096 || head % 8 != 0 || !read_at(head, &self, 8) || self != head) continue;
      for (uint64_t next = head; next != 0 && threads < 4096; threads++) {
        ErgoThreadBlock block;
        if (!read_at(next, &block, sizeof block) || (uint64_t)block.self != next) break;
        all += block.heap.stats.allocs;
        bytes += block.heap.stats.mapped_bytes;
        next = (uint64_t)block.all_next;
      }
      if (threads > most) most = threads, allocs = all, mapped = bytes;
    }
  }
  char text[64];
  int size = snprintf(text, sizeof text, "%llu %llu", allocs, mapped);
  int out = open(file, O_WRONLY | O_CREAT | O_TRUNC, 0600);
  if (most > 0 && out >= 0) (void)write(out, text, (size_t)size);
  if (out >= 0) close(out);
}

static void counted_exit(int status) {
  count();
  exit(status);
}
static void counted_exit_now(int status) {
  count();
  _exit(status);
}
__attribute__((used, section("__DATA,__interpose"))) static struct {
  const void *new, *old;
} exits[] = {{(const void *)counted_exit, (const void *)exit},
             {(const void *)counted_exit_now, (const void *)_exit}};
