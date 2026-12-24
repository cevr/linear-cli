# Gaps

What the Ergo compiler could not do for this program, or said wrongly, at the pin in
`ergo-toolchain.json` (darwin/arm64). The port has no `import go`, no `go.Foreign` and no `extern`.

Linear ships by the Go route on every platform. The native compiler builds it at this pin; gaps 1, 5, 7
and 12 keep the native build from shipping, 1 before all.

| Where                                                    | Gap                                                                                                                                               |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cmd/linear/main.ergo:42`                                | 1. The native `http` has no TLS and resolves no names, so a native linear cannot reach Linear at all                                              |
| `cli/issue.ergo:93`                                      | 2. The native compiler refuses a task that fails with more than one type; `Unread` wraps the four                                                 |
| `graphqlhttp/issue.ergo:61`                              | 3. The Go route cannot build a generic function that passes on its caller's codec; `items` reads pages as `json.Value`                            |
| `exchange/exchange.ergo:59`, `uploadhttp/upload.ergo:35` | 4. Std `http` changed since the earlier pin: `Request` has `RawPath`, `ForOrigin` a third argument                                                |
| `uploadhttp/upload.ergo:43`                              | 5. The native `SendURL` refuses a URL with a malformed percent escape, which the Go route sends                                                   |
| `exchange/exchange.ergo:73`                              | 6. The native compiler cannot infer `option.GetOr` over a prelude `Option`; the port uses the method                                              |
| `cmd/linear/main.ergo:42`                                | 7. The native `http` client ignores `HTTP_PROXY` and `HTTPS_PROXY`, which the original and the Go route follow                                    |
| `exchange/exchange.ergo:42`                              | 8. Std `http` gives a name that does not resolve as `Transport`, the cause of an exchange that broke; only its text says that nothing was sent    |
| `exchange/exchange.ergo:65`, `uploadhttp/upload.ergo:42` | 9. Std `http` takes three time limits from a client, checks them and never uses them, so a silent server holds a program for ever                 |
| `exchange/exchange.ergo:32`, `uploadhttp/upload.ergo:26` | 10. The Go route cannot build a `timeout.After` whose body gives an `http.Response`                                                               |
| `graphqlhttp/client.ergo:22`                             | 11. Std `json` decodes a long string from a stream in quadratic time, so an answer that is decoded is held twice: once as text, once as its value |
| `exchange/exchange.ergo:66`, `uploadhttp/upload.ergo:43` | 12. A deadline does not end the native `SendInto` or `SendURL`, so a silent server holds a native program for ever                                |

## 1. Native: `http` has no TLS and resolves no names

At this pin the native compiler builds and links linear on darwin, and `--version`, `--help` and
opening the browser work. But Linear is at `https://api.linear.app`, and the native `http` can
neither look that name up nor speak TLS (Ergo's `docs/specs/crypto-tls.md`), so no command that
asks Linear can work. The name of gap 8 gives the second line below. With a server on port 9999
that closes each connection:

```
native: Transport: TLS is not on the native route (docs/specs/crypto-tls.md)
        Transport: name resolution is not on the native route (docs/specs/crypto-tls.md)
go:     Transport: EOF
```

```ergo
import http
import io

func main() needs Ambient {
	let out = io.NewHost()
	let net = http.NewClient("https://127.0.0.1:9999", http.Limits{MaxBodyBytes: 100, MaxHeaderBytes: 1000, IdleTimeout: 1s, ReadHeaderTimeout: 1s, ReadBodyTimeout: 1s}, []http.Credential{}) catch {
	case _:
		out.Println("no client")
		return
	}
	let _ = net.Send(http.Request{Method: "GET", Path: "/", RawPath: "", Query: []http.Field{}, Header: []http.Field{}, Body: http.Buffered{Text: ""}}) catch {
	case http.RequestFailed as f:
		match f.Cause {
		case http.Transport as t:
			out.Println("Transport: " + t.Reason)
		case http.Malformed as m:
			out.Println("Malformed: " + m.Reason)
		case http.Refused:
			out.Println("Refused")
		case _:
			out.Println("another cause")
		}
		return
	}
	out.Println("answered")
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

## 8. A name that does not resolve is `Transport`

The cause says "the exchange broke", which for a change means that nobody knows what became of it.
Nothing was sent, so the port reads the text (`dial `) to say so. A connection the host refused is
`Refused`, as it should be.

```
Transport: dial tcp: lookup nowhere.invalid: no such host
```

```ergo
import http
import io

func main() needs Ambient {
	let out = io.NewHost()
	let net = http.NewClient("http://nowhere.invalid", http.Limits{MaxBodyBytes: 100, MaxHeaderBytes: 1000, IdleTimeout: 1s, ReadHeaderTimeout: 1s, ReadBodyTimeout: 1s}, []http.Credential{}) catch {
	case _:
		return
	}
	let _ = net.Send(http.Request{Method: "GET", Path: "/", RawPath: "", Query: []http.Field{}, Header: []http.Field{}, Body: http.Buffered{Text: ""}}) catch {
	case http.RequestFailed as f:
		match f.Cause {
		case http.Transport as t:
			out.Println("Transport: " + t.Reason)
		case _:
			out.Println("another cause")
		}
		return
	}
}
```

## 9. The time limits of an `http` client do nothing

`NewClient` and `NewNet` refuse a zero `IdleTimeout`, `ReadHeaderTimeout` or `ReadBodyTimeout` and
then use none of them: `docs/spec/stdlib.md` (http, item 2) says their time limit is the caller's
scope, and `runtime/v1/http/http_client.go` sets no timeout. A client written with `30s` in all three
reads as if it had a deadline. The port holds its own with `timeout.After`. The program below, with a
server on port 9999 that accepts and never answers, still waited when it was stopped after 5 seconds.

```
(no output after 5 s; killed)
```

```ergo
import http
import io

func main() needs Ambient {
	let out = io.NewHost()
	let net = http.NewClient("http://127.0.0.1:9999", http.Limits{MaxBodyBytes: 100, MaxHeaderBytes: 1000, IdleTimeout: 1s, ReadHeaderTimeout: 1s, ReadBodyTimeout: 1s}, []http.Credential{}) catch {
	case _:
		return
	}
	let _ = net.Send(http.Request{Method: "GET", Path: "/", RawPath: "", Query: []http.Field{}, Header: []http.Field{}, Body: http.Buffered{Text: ""}}) catch {
	case http.RequestFailed:
		out.Println("gave up")
		return
	}
	out.Println("answered")
}
```

## 10. Go route: `timeout.After` over an `http.Response`

`ergo check` accepts it and `ergo build` refuses it, unless `ERGO_FALLBACK=on`. The port gives a
record of the response's parts out of the body instead.

```
1 function bodies fall back to the text path (-fallback=off refuses them; pass -fallback=on or ERGO_FALLBACK=on to allow text fallback):
	main_1 (main.ergo): Go type spelling ergo.Releaser[github.com/cevr/ergo/runtime/v1/http.HTTPResponse]
```

```ergo
import http
import io
import time
import timeout

func main() needs Ambient {
	let out = io.NewHost()
	let net = http.NewClient("http://127.0.0.1:9999", http.Limits{MaxBodyBytes: 100, MaxHeaderBytes: 1000, IdleTimeout: 1s, ReadHeaderTimeout: 1s, ReadBodyTimeout: 1s}, []http.Credential{}) catch {
	case _:
		return
	}
	let said = with context { time.Scheduler: time.NewLiveScheduler() } {
		timeout.After(1s) { try net.Send(http.Request{Method: "GET", Path: "/", RawPath: "", Query: []http.Field{}, Header: []http.Field{}, Body: http.Buffered{Text: ""}}) }
	} catch {
	case timeout.Expired:
		out.Println("gave up")
		return
	case http.RequestFailed:
		out.Println("failed")
		return
	}
	out.Println("\(said.Status)")
}
```

## 11. `json.DecodeStream` is quadratic in the length of a string

`json.Decode` wants the whole text as one string, so the port joins the parts of an answer it kept
and holds the text and the decoded value at once. `json.DecodeStream` over the parts needs no such
copy, but it takes four times as long for a string twice as long: with it, `issue view` of a 50 MB
description took 11.4 s and 449 MB instead of 0.2 s and 249 MB, against 0.1 s and 150 to 200 MB for
the original. So `issue view` uses `json.Decode`. `api graphql` decodes nothing and is not affected.

```
go:     3200 KiB: Decode 4.755417ms, DecodeStream 65.978167ms
        6400 KiB: Decode 7.725125ms, DecodeStream 279.028542ms
        12800 KiB: Decode 8.729042ms, DecodeStream 864.19225ms
        25600 KiB: Decode 16.867292ms, DecodeStream 3.697389583s
native: 25600 KiB: Decode 94.453ms, DecodeStream 17.238498s
```

```ergo
import io
import json
import strings
import sync
import time

type Doc { A string }
type pieces { left sync.Ref[int] } implements io.Source

func Read(p pieces) Option[string] fails io.ReadFailed {
	let left = p.left.Get()
	p.left.Set(left - 1)
	if left == 1 { return Some[string]{Value: "\"}"} }
	if left < 1 { return None }
	Some[string]{Value: strings.Repeat("x", 65536)}
}

func main() needs Ambient {
	let out = io.NewHost()
	let clock = time.NewHost()
	for n in []int{50, 100, 200, 400} {
		let text = "{\"a\":\"" + strings.Repeat("x", 65536 * n) + "\"}"
		let start = clock.Now()
		let _ = json.Decode(json.Codec[Doc]{MaxBytes: 0, MaxDepth: 0}, text) catch {
		case _:
			return
		}
		let middle = clock.Now()
		let src = pieces{left: sync.NewRef[int](n + 1)}
		let _ = json.DecodeStream(json.Codec[Doc]{MaxBytes: 0, MaxDepth: 0}, first{rest: src, begun: sync.NewRef[bool](false)}) catch {
		case _:
			return
		}
		out.Println("\(n * 64) KiB: Decode \(middle.Sub(start)), DecodeStream \(clock.Now().Sub(middle))")
	}
}

type first { rest pieces, begun sync.Ref[bool] } implements io.Source

func Read(f first) Option[string] fails io.ReadFailed {
	if f.begun.Get() { return try f.rest.Read() }
	f.begun.Set(true)
	Some[string]{Value: "{\"a\":\""}
}
```

## 12. Native: a deadline does not end `SendInto`

`timeout.After` ends `Send` on both routes. On the native route it does not end `SendInto`: with a
server that accepts and never answers, the program below still waited when it was stopped after 5
seconds. `file download`, which uses `SendURL`, waits in the same way. The port reads every answer
through these two, so 21 of the 396 cells of `parity/writes.ts` fail on a native build, all of them
a server that goes silent before or inside its answer.

```
native: (no output after 5 s; killed)
go:     gave up
```

```ergo
import http
import io
import time
import timeout

func main() needs Ambient {
	let out = io.NewHost()
	let net = http.NewClient("http://127.0.0.1:9999", http.Limits{MaxBodyBytes: 100, MaxHeaderBytes: 1000, IdleTimeout: 1s, ReadHeaderTimeout: 1s, ReadBodyTimeout: 1s}, []http.Credential{}) catch {
	case _:
		return
	}
	let said = with context { time.Scheduler: time.NewLiveScheduler() } {
		timeout.After(1s) {
			let got = try net.SendInto(http.Request{Method: "GET", Path: "/", RawPath: "", Query: []http.Field{}, Header: []http.Field{}, Body: http.Buffered{Text: ""}}, http.Statuses{Values: []int{200}}, func(_ string) fails http.SinkFailed {})
			got.Status
		}
	} catch {
	case timeout.Expired:
		out.Println("gave up")
		return
	case _:
		out.Println("failed")
		return
	}
	out.Println("\(said)")
}
```
