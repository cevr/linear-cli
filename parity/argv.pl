# Pass exact non-NUL argv bytes to either control via exec (POSIX only).
#
# JS child_process only takes strings and encodes them as UTF-8. This test
# adapter does not decode or repair the bytes: each CLI must decode its own.
use strict;
use warnings;

my ($command, @hex) = @ARGV;
exec { $command } $command, map { pack "H*", $_ } @hex or die "$command: $!\n";
