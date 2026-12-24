# Gaps

What the Ergo compiler could not do for this program, or said wrongly, at the pin in
`ergo-toolchain.json` (darwin/arm64). The port has no `import go`, no `go.Foreign` and no `extern`.

| Where                                                     | Gap                                                                                                                                             |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `cmd/linear/main.ergo:48`                                 | 1. The native compiler cannot link a darwin program that runs `exec`, so linear cannot ship native there                                        |
| `cli/issue.ergo:93`                                       | 2. The native compiler refuses a task that fails with more than one type; `Unread` wraps the four                                               |
| `graphqlhttp/issue.ergo:62`                               | 3. The Go route cannot build a generic function that passes on its caller's codec; `items` reads pages as `json.Value`                          |
| `graphqlhttp/client.ergo:28`, `uploadhttp/upload.ergo:30` | 4. Std `http` changed since the earlier pin: `Request` has `RawPath`, `ForOrigin` a third argument                                              |
| `uploadhttp/upload.ergo:35`                               | 5. The native `SendURL` refuses a URL with a malformed percent escape, which the Go route sends; linear ships by the Go route on every platform |
| `graphqlhttp/answer.ergo:86`                              | 6. The native compiler cannot infer `option.GetOr` over a prelude `Option`; the port uses the method                                            |
| `cmd/linear/main.ergo:30`                                 | 7. The native `http` client ignores `HTTP_PROXY` and `HTTPS_PROXY`, which the original and the Go route follow                                  |

## 1. Native darwin link: `_setrlimit`

Ergo commit 698f2c4391 fixes it; the pin does not hold that commit. `ergo check` and the Go route
accept the program. For linux/arm64 the native compiler builds linear.

```
$ ergo-self build -o x .
ergo build: native route refused: probe/execrun.main: emit link: import: input 21: undefined symbol _setrlimit is not one this linker binds from libSystem (__NSGetExecutablePath, ___error, __exit, __tlv_bootstrap, _abort, _accept, _arc4random_buf, _bind, _bzero, _calloc, _chdir, _clock_gettime, _clonefile, _close, _closedir, _connect, _dup, _dup2, _execve, _exit, _faccessat, _fchmod, _fchmodat, _fclonefileat, _fcntl, _fdopendir, _flock, _fork, _free, _fstat, _fstatat, _fsync, _getcwd, _getenv, _getfsstat, _getpagesize, _getpeername, _getpid, _getppid, _getrlimit, _getsockname, _getsockopt, _grantpt, _ioctl, _isatty, _kevent, _kill, _killpg, _kqueue, _linkat, _listen, _lseek, _madvise, _malloc, _memcmp, _memcpy, _memmove, _memset, _mkdirat, _mmap, _munmap, _nanosleep, _open, _openat, _os_sync_wait_on_address, _os_sync_wake_by_address_all, _os_sync_wake_by_address_any, _pipe, _poll, _posix_openpt, _pread, _proc_pidinfo, _pthread_create, _pthread_join, _pthread_key_create, _pthread_mutex_lock, _pthread_mutex_unlock, _pthread_once, _pthread_setspecific, _pthread_sigmask, _ptsname_r, _pwrite, _raise, _read, _readdir, _readlinkat, _realpath, _recvmsg, _renameat, _renameatx_np, _sched_yield, _sendmsg, _setpgid, _setsid, _setsockopt, _sigaction, _sigpending, _sigprocmask, _sigwait, _socket, _stat, _statfs, _strlen, _strncmp, _symlinkat, _sysconf, _sysctl, _tcgetattr, _tcsetattr, _unlinkat, _unlockpt, _wait4, _waitpid, _write) [lane E3]
```

```ergo
import exec
import io
import os

func main() needs os.Ambient {
	let r = exec.NewHost().Run(exec.New("true", []string{})) catch {
	case _:
		return
	}
	io.NewHost().Println("\(r.Status)")
}
```

## 2. Native: a task with several failure types

`ergo check` and the Go route accept it. The refusal also lists `tasks.raceBody` and
`fs.ClosedShmRefusesEachOperation`, which the program does not use, so its other lines mislead.

```
ergo build: native route refused: probe/tasks4.main: tasks: a task failing with 2 types (the single-task runtime carries one) [lane CORE]
```

```ergo
import io
import os
import tasks

type A {}
type B {}

func step(n int) int fails A | B {
	if n == 9 { return A }
	if n == 8 { return B }
	n + 1
}

func main() needs os.Ambient {
	let out = io.NewHost()
	let got = tasks.Transform([]int{1, 2}, 2, step) catch {
	case _:
		[]int{}
	}
	out.Println("\(len(got))")
}
```

## 3. Go route: a generic function that passes on its caller's codec

`ergo check` exits 0 and `ergo build` exits 1, unless `ERGO_FALLBACK=on`. The native compiler
builds it.

```
nodes (main.ergo): call that passes the caller's witness
```

```ergo
import io
import json
import os

type Page[T] { Nodes []T }
type Node { Id string }
type Bad {}

func decode[T wire](text string) T fails Bad needs wired[T] {
	json.Decode(json.Codec[T]{MaxBytes: 0, MaxDepth: 0}, text) catch {
	case _:
		return Bad
	}
}

func nodes[T wire](text string) []T fails Bad needs wired[T] {
	let page = try decode[Page[T]](text)
	page.Nodes
}

func main() needs os.Ambient {
	let out = io.NewHost()
	let got = nodes[Node]("{\"nodes\":[{\"id\":\"a\"}]}") catch {
	case Bad:
		[]Node{}
	}
	out.Println("\(len(got))")
}
```

## 4. Sources of the earlier pin

Not a wrong diagnostic: both messages are right, and the sources were changed by hand. This is what
code written for the earlier std looks like now.

```
http.Request{…} does not set RawPath: a record literal names every field; write RawPath: …, or copy it from a value with http.Request{..v, …} (types.md, Zero values 2)
not enough arguments: want 3, have 2
```

```ergo
import config
import http

func get(body http.Body) http.Request {
	http.Request{Method: "GET", Path: "/", Query: []http.Field{}, Header: []http.Field{}, Body: body}
}

func key(k string) http.Credential fails http.InvalidClient {
	try http.ForOrigin("https://api.example.com", config.NewRedacted(k))
}

func main() {}
```

## 5. Native: `SendURL` refuses a malformed percent escape

The Go route and the original send `/%.txt` as it is. The native `std/http/fetchremotenative.ergo:62`
parses the whole URL with `url.Parse`, and its message blames the origin, which is valid.
`fetchlocalnative.ergo` has the web parse (`fetchWebParse`) that would accept it. On a native build five of the 60
L4 parity cases fail for this alone: `regression-L4-upload-14`, `-17`, `-18`, `-24` and `-58`.

```
native: malformed: the URL must have an http(s) origin without user information
go:     sent, and refused by the port
```

```ergo
import http
import io
import os

func main() needs os.Ambient {
	let out = io.NewHost()
	let origin = "http://127.0.0.1:9"
	let net = http.NewNet(http.Origins{Values: []string{origin}}, http.Limits{MaxBodyBytes: 100, MaxHeaderBytes: 1000, IdleTimeout: 1s, ReadHeaderTimeout: 1s, ReadBodyTimeout: 1s}, http.Follow{MaxHops: 0}) catch {
	case _:
		return
	}
	let said = net.SendURL(http.URLRequest{URL: origin + "/%.txt", Method: "GET", Header: []http.Field{}, Credentials: []http.Credential{}, Body: ""}) catch {
	case http.RequestFailed as f:
		match f.Cause {
		case http.Malformed as m:
			out.Println("malformed: " + m.Reason)
		case _:
			out.Println("sent, and refused by the port")
		}
		return
	case _:
		return
	}
	out.Println("\(said.Status)")
}
```

## 6. Native: `option.GetOr` does not infer its type from an `Option[string]`

The Go route builds and runs it. The native compiler refuses the function form and builds the method
form (`named().GetOr("none")`), so the port uses the method.

```
native: main.ergo:7:36: S108: the argument has type Option[string], which does not match Option[T] (D6; type inference)
go:     x
```

```ergo
import io
import option

func named() Option[string] { Some[string]{Value: "x"} }

func main() needs Ambient {
	io.NewHost().Println(option.GetOr(named(), "none"))
}
```

## 7. Native: `NewClient` ignores `HTTP_PROXY` and `HTTPS_PROXY`

The Go route and the original send through the proxy the environment names. The native client does
not, so behind a proxy a native linear would reach nothing. Run with `HTTP_PROXY` naming a proxy
that answers `from the proxy`:

```
native: no response
go:     from the proxy
```

```ergo
import http
import io

func main() needs Ambient {
	let out = io.NewHost()
	let net = http.NewClient("http://example.invalid", http.Limits{MaxBodyBytes: 100, MaxHeaderBytes: 1000, IdleTimeout: 1s, ReadHeaderTimeout: 1s, ReadBodyTimeout: 1s}, []http.Credential{}) catch {
	case _:
		return
	}
	let said = net.Send(http.Request{Method: "GET", Path: "/", RawPath: "", Query: []http.Field{}, Header: []http.Field{}, Body: http.Buffered{Text: ""}}) catch {
	case http.RequestFailed:
		out.Println("no response")
		return
	}
	out.Println(said.Body)
}
```
