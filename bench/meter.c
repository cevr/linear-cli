// Runs one command N times, one at a time, and prints one JSON line a run: what the kernel
// counted for that process alone, read from its zombie before it is reaped (as /usr/bin/time -l
// does). Output of the command goes to /dev/null. macOS only.
//   meter N COMMAND [ARG...]
#include <fcntl.h>
#include <libproc.h>
#include <mach/mach_time.h>
#include <signal.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/resource.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

extern char **environ;

int main(int argc, char **argv) {
  if (argc < 3) return 2;
  mach_timebase_info_data_t base;
  mach_timebase_info(&base);
  posix_spawn_file_actions_t files;
  posix_spawn_file_actions_init(&files);
  posix_spawn_file_actions_addopen(&files, 0, "/dev/null", O_RDONLY, 0);
  posix_spawn_file_actions_addopen(&files, 1, "/dev/null", O_WRONLY, 0);
  posix_spawn_file_actions_addopen(&files, 2, "/dev/null", O_WRONLY, 0);
  for (int n = atoi(argv[1]); n > 0; n--) {
    pid_t pid;
    uint64_t start = clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW);
    if (posix_spawn(&pid, argv[2], &files, NULL, argv + 2, environ) != 0) return 1;
    // A silent program must not hold the bench for ever.
    siginfo_t info;
    alarm(30);
    if (waitid(P_PID, (id_t)pid, &info, WEXITED | WNOWAIT) != 0) return 1;
    alarm(0);
    uint64_t end = clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW);
    struct rusage_info_v4 seen;
    if (proc_pid_rusage(pid, RUSAGE_INFO_V4, (rusage_info_t *)&seen) != 0) return 1;
    struct rusage used;
    int status;
    wait4(pid, &status, 0, &used);
    if (!WIFEXITED(status)) return 1;
    printf("{\"exit\":%d,\"instructions\":%llu,\"cycles\":%llu,\"cpu_us\":%llu,"
           "\"footprint\":%llu,\"faults\":%ld,\"wall_us\":%llu}\n",
           WEXITSTATUS(status), seen.ri_instructions, seen.ri_cycles,
           (seen.ri_user_time + seen.ri_system_time) * base.numer / base.denom / 1000,
           seen.ri_lifetime_max_phys_footprint, used.ru_minflt + used.ru_majflt,
           (end - start) / 1000);
  }
  return 0;
}
