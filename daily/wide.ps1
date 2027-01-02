# Every ordinary share of Taiwan and the few depositary receipts (about 2,000), beside the pool of about 200 in tw.json. Loaded by market-update.ps1 and built on its helpers.
#   wide.json   one list a column: score, setup, indicators and what the filters of the page need. The page reads it with the other markets.
#   bars.json   one line a stock: daily bars, institutions, margin and fundamentals. Every line becomes a document of its own (google/publish.py), which the page asks for when somebody opens that stock.
# The bars come from Yahoo once, some hundred with every run and the largest companies first. From then on the exchanges' own file of the day adds one bar to all of them.
# So Yahoo is asked for a few dozen stocks a run instead of 2,000, and a stock that leaves the pool is still there.
$wideBatch = 700   # stocks fetched from Yahoo in one run at most
$wideAgain = 60    # of these, the ones fetched again in turn, so that nothing wrong stays for long
$wideDays = 7      # days of institutions and of margin one run catches up on at most
$wideUntil = 600   # second of the run after which no more of these days are asked for
$wideSetups = '無明確型態', '過熱', '空頭走勢', '帶量突破', '拉回月線', '多頭續強', '低檔轉強'   # the numbers SwingScore gives them

# One line of bars.json. In C# because there are five million numbers; nothing newer than C# 5. NaN is a number nobody knows, null in the file.
if (-not ('WideStock' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
public sealed class WideStock {
  // Every group is a list of days or periods, "d", with its values beside it. The first one, without a name, is the daily bars
  static readonly string[][] Groups = {
    new[] { "", "o", "h", "l", "c", "v" }, new[] { "chip", "foreign", "trust", "dealer" }, new[] { "margin", "long", "short" },
    new[] { "revenue", "v", "ytd" }, new[] { "eps", "v", "margin" }, new[] { "holders", "big", "top", "n" }, new[] { "value", "pe", "yield", "pb" }
  };
  static readonly string[] Prices = { "d", "o", "h", "l", "c", "v" };
  static readonly CultureInfo Inv = CultureInfo.InvariantCulture;
  const string Letters = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_";
  readonly Dictionary<string, List<double>> lists = new Dictionary<string, List<double>>();
  public readonly string Code;
  public int Got;   // the day the bars were last taken as a whole

  public WideStock(string code) { Code = code; foreach (var g in Groups) for (int i = 0; i < g.Length; i++) lists[Name(g, i)] = new List<double>(); }
  static string Name(string[] g, int i) { string key = i == 0 ? "d" : g[i]; return g[0] == "" ? key : g[0] + "." + key; }

  // ---------- the file ----------
  public static Dictionary<string, WideStock> Load(string path) {
    var all = new Dictionary<string, WideStock>();
    foreach (var line in File.ReadLines(path, Encoding.UTF8)) if (line.StartsWith("{\"symbol\":\"", StringComparison.Ordinal)) { var x = Read(line); all[x.Code] = x; }
    return all;
  }
  static WideStock Read(string s) {
    int p = 11, q = s.IndexOf('"', p); var x = new WideStock(s.Substring(p, q - p)); string group = ""; p = q + 1;
    while (p < s.Length) {
      if (s[p] == '}') { group = ""; p++; continue; }
      if (s[p] != '"') { p++; continue; }
      q = s.IndexOf('"', p + 1); string key = s.Substring(p + 1, q - p - 1); p = q + 2;
      if (s[p] == '{') { group = key + "."; p++; }
      else if (s[p] == '[') {
        q = s.IndexOf(']', p); List<double> list;
        if (x.lists.TryGetValue(group + key, out list)) for (int from = p + 1; from < q;) { int to = s.IndexOf(',', from, q - from); if (to < 0) to = q; list.Add(s[from] == 'n' ? double.NaN : double.Parse(s.Substring(from, to - from), NumberStyles.Float, Inv)); from = to + 1; }
        p = q + 1;
      }
      else { q = p; while (q < s.Length && s[q] != ',' && s[q] != '}') q++; if (key == "got") x.Got = int.Parse(s.Substring(p, q - p), Inv); p = q; }
    }
    return x;
  }
  public static string Text(double x) { return double.IsNaN(x) ? "null" : x == 0 ? "0" : x.ToString("0.######", Inv); }
  public static string Join(IList<double> list, int digits) {
    var b = new StringBuilder(); for (int i = 0; i < list.Count; i++) { if (i > 0) b.Append(','); b.Append(Text(double.IsNaN(list[i]) ? list[i] : Math.Round(list[i], digits, MidpointRounding.AwayFromZero))); } return b.ToString();
  }
  string Line() {
    var b = new StringBuilder("{\"symbol\":\"" + Code + "\",\"got\":" + Got.ToString(Inv));
    foreach (var g in Groups) {
      if (lists[Name(g, 0)].Count == 0) continue;
      b.Append(g[0] == "" ? "," : ",\"" + g[0] + "\":{");
      for (int i = 0; i < g.Length; i++) { b.Append(i > 0 ? ",\"" : "\"").Append(i == 0 ? "d" : g[i]).Append("\":["); var list = lists[Name(g, i)]; for (int j = 0; j < list.Count; j++) { if (j > 0) b.Append(','); b.Append(Text(list[j])); } b.Append(']'); }
      if (g[0] != "") b.Append('}');
    }
    return b.Append('}').ToString();
  }
  // Written beside it first: a run that is cut off must not leave half a file, which the next one would take for the good one
  public static void Save(string path, WideStock[] all) {
    using (var w = new StreamWriter(path + ".part", false, new UTF8Encoding(false))) { w.Write("{\"rows\":["); for (int i = 0; i < all.Length; i++) { w.Write(i > 0 ? ",\n" : "\n"); w.Write(all[i].Line()); } w.Write("\n]}"); }
    File.Delete(path); File.Move(path + ".part", path);
  }

  // ---------- the lists ----------
  public double[] List(string key) { return lists[key].ToArray(); }
  public int[] Days(string group) { return lists[group == "" ? "d" : group + ".d"].ConvertAll(x => (int)x).ToArray(); }
  // The days of a group that any of the stocks has
  public static int[] Known(IEnumerable<WideStock> all, string group) { var set = new SortedSet<int>(); foreach (var x in all) foreach (int d in x.Days(group)) set.Add(d); var o = new int[set.Count]; set.CopyTo(o); return o; }
  // Puts the values of one day in their place, or corrects them. "fresh" leaves a day alone that is there already. The newest ones are kept
  public void Put(string group, int day, double[] values, int keep, bool fresh) {
    var g = Array.Find(Groups, x => x[0] == group); int at = lists[Name(g, 0)].BinarySearch(day); if (at >= 0 && fresh) return;
    for (int i = 0; i < g.Length; i++) { var list = lists[Name(g, i)]; double x = i == 0 ? day : values[i - 1]; if (at >= 0) list[at] = x; else list.Insert(~at, x); if (list.Count > keep) list.RemoveAt(0); }
  }

  // ---------- the daily bars ----------
  public int Count { get { return lists["d"].Count; } }
  public int First { get { return Count == 0 ? 0 : (int)lists["d"][0]; } }
  public int Last { get { return Count == 0 ? 0 : (int)lists["d"][Count - 1]; } }
  public bool Has(int day) { return lists["d"].BinarySearch(day) >= 0; }
  // A whole series in place of the present one, without what is newer than the last of the sessions "open". Yahoo counts shares, the page lots of 1,000
  public void Take(IList<string> d, IList<string> o, IList<string> h, IList<string> l, IList<string> c, IList<string> v, double per, int[] open, int keep) {
    var g = Groups[0]; var from = new[] { d, o, h, l, c, v }; var was = Array.ConvertAll(g, x => new List<double>(lists[x == "" ? "d" : x]));
    int n = d.Count; while (n > 0 && int.Parse(d[n - 1], Inv) > open[open.Length - 1]) n--;
    for (int i = 0; i < g.Length; i++) { var list = lists[Name(g, i)]; list.Clear(); for (int j = 0; j < n; j++) { double x = double.Parse(from[i][j], NumberStyles.Float, Inv); list.Add(i == 5 ? Math.Round(x / per) : x); } }
    // A session Yahoo has lost, or does not have yet, stays as it was, in the prices of the new series
    for (int j = 1; j < was[0].Count; j++) {
      int day = (int)was[0][j], at = lists["d"].BinarySearch(was[0][j - 1]); if (at < 0 || Has(day) || Array.BinarySearch(open, day) < 0) continue;
      double k = lists["c"][at] / was[4][j - 1]; if (Math.Abs(k - 1) < 0.002) k = 1;
      Put("", day, new[] { Math.Round(k * was[1][j], 4), Math.Round(k * was[2][j], 4), Math.Round(k * was[3][j], 4), Math.Round(k * was[4][j], 4), Math.Round(was[5][j] / k) }, int.MaxValue, true);
    }
    int more = Count - keep; if (more > 0) foreach (var x in Prices) lists[x].RemoveRange(0, more);
  }
  public void Cut(int last) { while (Last > last) foreach (var x in Prices) lists[x].RemoveAt(lists[x].Count - 1); }
  // One session as the exchange has it. Without a trade it is a flat bar without volume, as Yahoo has it too
  public void Add(int day, double[] x, int keep) {
    if (x[3] > 0) { Put("", day, x, keep, false); return; }
    int at = lists["d"].BinarySearch(day); if (at >= 0 || at == -1) return; double was = lists["c"][~at - 1]; Put("", day, new[] { was, was, was, was, 0 }, keep, true);
  }
  // The exchange's numbers win over Yahoo's, which can be incomplete for hours. Not when open and close are off by the same factor: then Yahoo has rescaled the series for new shares already
  public void Correct(int day, double[] x) {
    int at = lists["d"].BinarySearch(day); if (at < 0 || !(x[3] > 0)) return; double o = x[0] / lists["o"][at], c = x[3] / lists["c"][at];
    if (Math.Abs(o - 1) > 0.02 && Math.Abs(o / c - 1) < 0.005) return; Put("", day, x, Count, false);
  }
  // The last day among the newest ones on which the price moved further than "limit". In Taiwan nothing may move by more than 10%: new shares, less capital, or the first days on the market
  public int Jump(int within, double limit) { var c = lists["c"]; for (int i = Count - 1; i > 0 && i >= Count - within; i--) if (Math.Abs(c[i] / c[i - 1] - 1) > limit) return (int)lists["d"][i]; return 0; }
  public double Close { get { return Count == 0 ? double.NaN : lists["c"][Count - 1]; } }
  // How many of these days it lacks since its first bar
  public int Lacks(int[] days) { int n = 0; foreach (int d in days) if (d > First && !Has(d)) n++; return n; }
  // The newest session out of a list of quotes. Late trades move the volume for hours, so a bar that is there only gives way to another close, or to a volume that is off by more than 3%
  public void Quote(int day, double[] x, int keep) {
    int at = lists["d"].BinarySearch(day); if (at >= 0 && Math.Abs(lists["c"][at] / x[3] - 1) < 0.0005 && Math.Abs(lists["v"][at] - x[4]) <= 0.03 * x[4]) return;
    Put("", day, x, keep, false);
  }
  static DateTime Date(int d) { return new DateTime(d / 10000, d / 100 % 100, d % 100); }
  // Whether the series was fetched long enough after such a day for Yahoo to have rescaled it
  public bool Settled(int day) { return day == 0 || (Got > 0 && (Date(Got) - Date(day)).TotalDays >= 7); }

  // ---------- what the list of the page needs beside the score ----------
  public string Spark(int count) {
    var c = lists["c"]; int from = Math.Max(0, c.Count - count); double lo = double.MaxValue, hi = double.MinValue; for (int i = from; i < c.Count; i++) { lo = Math.Min(lo, c[i]); hi = Math.Max(hi, c[i]); }
    var b = new StringBuilder(); for (int i = from; i < c.Count; i++) b.Append(Letters[hi > lo ? (int)Math.Round(63 * (c[i] - lo) / (hi - lo)) : 0]); return b.ToString();
  }
  // What was traded a day, mean of 20 sessions, in "per" of the currency
  public double Turnover(double per) { List<double> c = lists["c"], v = lists["v"]; int n = Math.Min(20, Count); double sum = 0; for (int i = Count - n; i < Count; i++) sum += c[i] * v[i]; return n > 0 ? sum / (per * n) : 0; }
  static double Newest(List<double> list) { return list.Count == 0 ? double.NaN : list[list.Count - 1]; }
  // Sessions in a row with more bought (+) or more sold (-)
  static double Streak(List<double> list) { int n = list.Count, side = n == 0 ? 0 : Math.Sign(list[n - 1]), run = 0; while (side != 0 && run < n && Math.Sign(list[n - 1 - run]) == side) run++; return n == 0 ? double.NaN : side * run; }
  // 0 turnover of a day in NT$10,000, mean of 20, 1 and 2 streaks of foreign investors and trusts, 3 what all institutions bought in 5 days in percent of the volume, 4 margin loans against 5 days before in percent,
  // 5 price-earnings, 6 price-book, 7 yield, 8 and 9 revenue of the month and of the year against the year before in percent, 10 earnings per share, 11 operating margin, 12 part held in accounts of more than 400 lots
  public double[] Facts() {
    List<double> v = lists["v"], days = lists["chip.d"], loans = lists["margin.long"], months = lists["revenue.d"], sales = lists["revenue.v"]; double lots = 0, volume = 0, loan = double.NaN, yoy = double.NaN;
    for (int i = Math.Max(0, days.Count - 5); i < days.Count; i++) { lots += lists["chip.foreign"][i] + lists["chip.trust"][i] + lists["chip.dealer"][i]; int at = lists["d"].BinarySearch(days[i]); if (at >= 0) volume += v[at]; }
    int span = Math.Min(5, loans.Count - 1); if (span > 0) { double was = loans[loans.Count - 1 - span]; if (was != 0) loan = 100 * (Newest(loans) - was) / was; }
    if (months.Count > 0) { int at = months.BinarySearch(Newest(months) - 100); if (at >= 0 && sales[at] > 0) yoy = 100 * (Newest(sales) / sales[at] - 1); }
    return new[] { Turnover(10), Streak(lists["chip.foreign"]), Streak(lists["chip.trust"]), days.Count > 0 && volume > 0 ? 100 * lots / volume : double.NaN, loan,
      Newest(lists["value.pe"]), Newest(lists["value.pb"]), Newest(lists["value.yield"]), yoy, Newest(lists["revenue.ytd"]), Newest(lists["eps.v"]), Newest(lists["eps.margin"]), Newest(lists["holders.big"]) };
  }
}
'@
}

# One session of every share on both exchanges: code -> open, high, low, close, lots. Zeros for a share nobody traded. Nothing when one of the exchanges does not have the day yet
function Read-BarDay([string]$d) {
  $map = @{}
  $a = Get-Json "https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=$d&type=ALLBUT0999&response=json" 5000; Start-Sleep -Seconds 3
  if ($a.stat -ne 'OK' -or [string]$a.date -ne $d) { return }; $a = @($a.tables | Where-Object { @($_.fields) -contains '收盤價' })[0]
  $b = Get-Json "https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=$(Format-Slash $d)&response=json" 5000; Start-Sleep -Milliseconds 600
  if ([string]$b.date -ne $d -or -not @($b.tables[0].data).Count) { return }; $b = $b.tables[0]
  foreach ($q in @(@($a, '開盤價', '最高價', '最低價', '收盤價', '成交股數'), @($b, '開盤', '最高', '最低', '收盤', '成交股數'))) {
    $head = @($q[0].fields | ForEach-Object { ([string]$_).Trim() }); $at = @(foreach ($i in 1..5) { $k = [Array]::IndexOf($head, $q[$i]); if ($k -lt 0) { throw "the exchange's file of $d has no column $($q[$i])" }; $k })
    foreach ($r in $q[0].data) {
      $code = ([string]$r[0]).Trim(); if ($code -notmatch $share) { continue }
      $map[$code] = [double[]]@((ConvertTo-Num $r[$at[0]]), (ConvertTo-Num $r[$at[1]]), (ConvertTo-Num $r[$at[2]]), (ConvertTo-Num $r[$at[3]]), [Math]::Round((ConvertTo-Num $r[$at[4]]) / 1000))
    }
  }
  $map
}
# The newest copy of a file: this run's, or the last good one
function Find-Newest([string]$Name) { foreach ($p in (Join-Path $OutDir "$Name.json"), (Join-Path (Join-Path $OutDir 'last-good') "$Name.json")) { if (Test-Path $p) { return $p } } }
# null would become 0 in a list of numbers
function ConvertTo-Gap($v) { if ($null -eq $v) { [double]::NaN } else { [double]$v } }
# A list of texts in one call: one for each of 14,000 would take seconds
function ConvertTo-JsonList([string[]]$List) { if (-not $List.Count) { return '[]' }; (ConvertTo-Json -InputObject $List -Compress).Replace('\u0026', '&').Replace('\u0027', "'").Replace('\u003c', '<').Replace('\u003e', '>') }

# Fetches from Yahoo what is missing or has to be looked at again
function Update-WideBars($All, $Stocks, $Hot, [int[]]$Sessions, [int]$Today, $Warn) {
  $rights = @{}; if ($script:facts.dividends) { foreach ($x in $script:facts.dividends.Values) { if ($x.type -match '權' -and $x.day -le $Today) { $rights[$x.code] = [Math]::Max([int]$rights[$x.code], [int]$x.day) } } }
  $from = [int]$now.ToOffset([TimeSpan]::FromHours(8)).AddDays(-30).ToString('yyyyMMdd', $inv)
  $new = @(); $again = @(); $turn = @()
  foreach ($s in $Stocks.Values) {
    if ($Hot.Contains($s.code)) { continue }; $f = $All[$s.code]; $r = [int]$rights[$s.code]; if ($r -lt $from) { $r = 0 }
    if (-not $f.Count) { $new += $s } elseif (-not $f.Settled($f.Jump(20, 0.11)) -or -not $f.Settled($r)) { $again += $s } else { $turn += @{ code = $s.code; board = $s.board; got = $f.Got } }
  }
  $queue = @(@($again) + @($turn | Sort-Object { $_.got }, { $_.code } | Select-Object -First $wideAgain) + @($new | Sort-Object { -[double]$_.cap }, { $_.code }) | Select-Object -First $wideBatch)
  $url = @{}; foreach ($s in $queue) { $url[$s.code] = Get-YahooUrl (Get-YahooName 'tw' $s.code ($s.board -eq 'tpex')) }
  $got = @{}; if ($url.Count) { try { $got = Get-Batch @($url.Values) } catch { [void]$Warn.Add($_.Exception.Message) } }
  $fail = @(); $n = 0
  foreach ($s in $queue) {
    try {
      if (-not $got.ContainsKey($url[$s.code])) { throw 'no answer' }
      $b = (ConvertFrom-Yahoo ($got[$url[$s.code]] | ConvertFrom-Json) $now).bars; Remove-PhantomBar $b $script:wideOpen
      $f = $All[$s.code]; $f.Take($b.d, $b.o, $b.h, $b.l, $b.c, $b.v, 1000, $Sessions, $Bars); $f.Got = $Today; $n++
    } catch { $fail += $s.code }
  }
  if ($fail.Count) { [void]$Warn.Add("no bars from Yahoo: $($fail.Count) ($(@($fail | Select-Object -First 10) -join ' '))") }
  [void]$Warn.Add("$n stocks taken from Yahoo, $($again.Count) of them because of new shares or a jump")
}
# Adds the sessions most of the stocks lack, from the exchanges' files. The newest one is always read: it corrects what Yahoo has just given
function Update-WideDays($All, $Stocks, $Hot, [int[]]$Sessions, $Warn) {
  $others = @(foreach ($s in $Stocks.Values) { if (-not $Hot.Contains($s.code)) { $All[$s.code] } }); $added = @()
  foreach ($d in @($Sessions | Select-Object -Last 10)) {
    $old = @($others | Where-Object { $_.Count -and $_.First -lt $d }); $lack = @($old | Where-Object { -not $_.Has($d) }); $many = $lack.Count -gt 0.05 * $old.Count
    if (-not $many -and $d -ne $Sessions[-1]) { continue }
    try { $x = Read-Day 'bars' $d } catch { [void]$Warn.Add("the exchanges' file of ${d}: $($_.Exception.Message)"); break }
    if (-not $x) { [void]$Warn.Add("the exchanges do not have $d yet"); break }
    foreach ($f in $old) { $v = $x[$f.Code]; if (-not $v) { continue }; if ($f.Has($d)) { $f.Correct($d, $v) } else { $f.Add($d, $v, $Bars) } }; if ($many) { $added += $d }
  }
  if ($added.Count) { [void]$Warn.Add("sessions added from the exchanges: $($added -join ' ')") }
}
# Institutions and margin of the days nobody has yet, newest first, then the fundamentals this run has read
function Update-WideFacts($All, $Stocks, [int[]]$Sessions, $Warn) {
  foreach ($kind in 'chip', 'margin') {
    $have = [WideStock]::Known($All.Values, $kind)
    foreach ($d in @($Sessions | Select-Object -Last $chipDays | Where-Object { $have -notcontains $_ } | Sort-Object -Descending | Select-Object -First $wideDays)) {
      if ($watch.Elapsed.TotalSeconds -gt $wideUntil) { break }
      try { $x = Read-Day $kind $d } catch { [void]$Warn.Add("$kind of ${d}: $($_.Exception.Message)"); break }; if (-not $x) { continue }
      foreach ($c in $Stocks.Keys) { $v = $x[$c]; if (-not $v) { if ($kind -eq 'margin') { continue }; $v = 0, 0, 0 }; $All[$c].Put($kind, $d, [double[]]$v, $chipDays, $false) }
    }
  }
  # Asked for here only when the same parts of macro.json did not get them in this run
  $old = Get-LastGood 'macro'
  foreach ($part in 'Revenue', 'Value', 'Eps', 'Holders') { if (-not $script:facts.ContainsKey($part)) { try { [void]@(& "Get-Macro$part") } catch { [void]$Warn.Add("${part}: $($_.Exception.Message)") } } }
  $f = $script:facts
  foreach ($q in @(@('revenue', 25, 'v', 'ytd'), @('eps', 9, 'v', 'margin'), @('holders', 26, 'big', 'top', 'n'))) {
    $kind = $q[0]; $keys = $q[2..($q.Count - 1)]; if (-not $f.ContainsKey($kind)) { continue }
    # a month that is only named for comparison has no total of its year, and does not replace one that has it
    foreach ($c in $f[$kind].get_Keys()) { if ($Stocks.Contains($c)) { $add = $f[$kind][$c]; foreach ($d in $add.get_Keys()) { $All[$c].Put($kind, [int]$d, [double[]]@(foreach ($k in $keys) { ConvertTo-Gap $add[$d][$k] }), $q[1], ($kind -eq 'revenue' -and $null -eq $add[$d].ytd)) } } }
  }
  if ($f.ContainsKey('value')) { foreach ($c in $f.value.map.get_Keys()) { if ($Stocks.Contains($c)) { $x = $f.value.map[$c]; $All[$c].Put('value', $f.value.day, [double[]]@(foreach ($k in 'pe', 'yield', 'pb') { ConvertTo-Gap $x[$k] }), 1, $false) } } }
}

# The columns of wide.json that hold numbers: the place of each in what SwingScore.Rate and WideStock.Facts return, and its decimals
$wideRate = [ordered]@{ score = 0, 0; setup = 1, 0; hits = 3, 0; rsi = 4, 2; k = 5, 2; kd = 6, 2; volr = 7, 3; rs20 = 8, 2; rs60 = 9, 2; hi20 = 10, 4; lo20 = 11, 4; ma20 = 12, 4; ma60 = 13, 4; atr = 14, 4; chg = 15, 3; ret20 = 16, 3 }
$wideFacts = [ordered]@{ value = 0, 0; foreign = 1, 0; trust = 2, 0; share = 3, 2; loan = 4, 2; pe = 5, 2; pb = 6, 2; yield = 7, 2; yoy = 8, 2; ytd = 9, 2; eps = 10, 2; margin = 11, 2; big = 12, 2 }
function Update-Wide {
  $warn = New-Object Collections.ArrayList; $today = [int]$now.ToOffset([TimeSpan]::FromHours(8)).ToString('yyyyMMdd', $inv)
  $hot = Read-Bars 'tw'; if (-not $hot -or -not $hot['bench']) { throw 'the index is missing' }
  $bd = $hot['bench'].d; $bc = $hot['bench'].c; $script:wideOpen = New-Object Collections.Generic.HashSet[string]; foreach ($d in $bd) { [void]$script:wideOpen.Add([string]$d) }
  $t = Read-TwLists; $stocks = [ordered]@{}; foreach ($s in @($t.listed) + @($t.otc) + @($t.idle) | Sort-Object { $_.code }) { $stocks[$s.code] = $s }
  $path = Find-Newest 'bars'; $all = if ($path) { [WideStock]::Load($path) } else { New-Object 'Collections.Generic.Dictionary[string,WideStock]' }
  $had = @($all.Values | Where-Object { $_.Count -gt 70 }).Count; foreach ($c in $stocks.Keys) { if (-not $all.ContainsKey($c)) { $all[$c] = New-Object WideStock $c } }
  # The pool has its bars already
  foreach ($c in $hot.Keys) { if ($stocks.Contains($c)) { $r = $hot[$c].row; $all[$c].Take([string[]]$r.d, [string[]]$r.o, [string[]]$r.h, [string[]]$r.l, [string[]]$r.c, [string[]]$r.v, 1, $bd, $Bars); $all[$c].Got = $today } }
  foreach ($f in $all.Values) { $f.Cut($bd[-1]) }
  if (-not $script:facts.ContainsKey('dividends')) { $old = Get-LastGood 'macro'; try { [void]@(Get-MacroDividends) } catch { [void]$warn.Add("dividends: $($_.Exception.Message)") } }
  Update-WideBars $all $stocks $hot $bd $today $warn
  Update-WideDays $all $stocks $hot $bd $warn
  Update-WideFacts $all $stocks $bd $warn

  # The newest day that most of them have. A stock without it does not trade at the moment, one with fewer than 71 bars has no score yet
  $rated = @(foreach ($c in $stocks.Keys) { $f = $all[$c]; if ($f.Count -gt 70) { $f } }); if ($rated.Count -lt 150) { throw "only $($rated.Count) stocks have bars" }
  $asOf = [int](@($rated | Group-Object Last | Sort-Object { -$_.Count }, { -[int]$_.Name })[0].Name); $before = $bd[[Array]::BinarySearch($bd, $asOf) - 1]
  $cols = [ordered]@{}; foreach ($k in @('weight', 'was', 'wasSetup') + @($wideRate.Keys) + @($wideFacts.Keys)) { $cols[$k] = New-Object Collections.Generic.List[double] }
  $words = [ordered]@{}; foreach ($k in 'code', 'name', 'abbr', 'board', 'sector', 'sub', 'themes', 'group', 'spark') { $words[$k] = New-Object Collections.Generic.List[string] }
  $dates = New-Object Collections.Generic.List[double]; $closes = New-Object Collections.Generic.List[double]
  foreach ($f in $rated) {
    if ($f.Last -lt $asOf) { continue }; $s = $stocks[$f.Code]; $d = $f.Days(''); $h = $f.List('h'); $l = $f.List('l'); $c = $f.List('c'); $v = $f.List('v'); $i = $d.Length - 1
    $r = [SwingScore]::Rate($d, $h, $l, $c, $v, $bd, $bc, $i); if (-not $r) { continue }
    $w = [SwingScore]::Rate($d, $h, $l, $c, $v, $bd, $bc, $i - 1); $turned = $w -and ($r[2] -ne $w[2] -or ($r[2] -and $r[1] -ne $w[1]))
    $k = Get-TwClass $f.Code $t.ind[$f.Code]; $x = @($f.Code, $s.name, [string]$t.en[$f.Code], $s.board, $k.sector, $k.sub, $k.themes, $k.group, $f.Spark(60)); $n = 0; foreach ($q in $words.Values) { $q.Add($x[$n++]) }
    $dates.Add($d[$i]); $closes.Add($c[$i]); $cols.weight.Add($(if ($s.name -match '-DR$') { [double]::NaN } else { 100 * $s.n * $c[$i] / $(if ($s.board -eq 'twse') { $t.capSum } else { $t.otcSum }) }))   # depositary receipts are not part of the index
    $cols.was.Add($(if ($turned) { $w[0] } else { [double]::NaN })); $cols.wasSetup.Add($(if ($turned) { $w[1] } else { [double]::NaN }))
    foreach ($q in $wideRate.Keys) { $cols[$q].Add($r[$wideRate[$q][0]]) }; $x = $f.Facts(); foreach ($q in $wideFacts.Keys) { $cols[$q].Add($x[$wideFacts[$q][0]]) }
  }
  $n = $closes.Count; if ($n -lt 150 -or $n -lt 0.9 * $had) { throw "only $n stocks have a score, the last good file has bars of $had" }
  $waiting = @($stocks.Keys | Where-Object { -not $all[$_].Count }).Count; $young = @($stocks.Keys | Where-Object { $all[$_].Count -gt 0 -and $all[$_].Count -le 70 }).Count
  $counts = [ordered]@{ symbol = 'counts'; kind = 'counts'; day = $asOf; before = $before; listed = $stocks.Count; rated = $n; waiting = $waiting; young = $young; stopped = $stocks.Count - $n - $waiting - $young }
  if ($waiting) { [void]$warn.Add("$waiting of $($stocks.Count) stocks still have no bars, the next runs fetch them") }
  # Ex-dividend days of every stock, macro.json only has the pool's
  $ex = if ($script:facts.dividends) { $mine = @{}; foreach ($k in $script:facts.dividends.Keys) { $x = $script:facts.dividends[$k]; if ($stocks.Contains($x.code)) { $mine[$k] = $x } }; New-Dividends 'tw' $mine } else { (Get-LastGood 'wide')['dividend-tw'] }
  $digits = @{ weight = 6; was = 0; wasSetup = 0 }; foreach ($k in $wideRate.Keys) { $digits[$k] = $wideRate[$k][1] }; foreach ($k in $wideFacts.Keys) { $digits[$k] = $wideFacts[$k][1] }
  $parts = @('"symbol":"stocks","kind":"stocks","market":"tw","setups":' + (ConvertTo-JsonList $wideSetups)) + @(foreach ($k in $words.Keys) { '"' + $k + '":' + (ConvertTo-JsonList $words[$k].ToArray()) }) +
    @(('"date":[' + [WideStock]::Join($dates, 0) + ']'), ('"close":[' + [WideStock]::Join($closes, 6) + ']')) + @(foreach ($k in $cols.Keys) { '"' + $k + '":[' + [WideStock]::Join($cols[$k], $digits[$k]) + ']' })
  $meta = '{"label":' + (ConvertTo-JsonText '全部台股') + ',"value":' + (ConvertTo-JsonText '證交所與櫃買中心的全部普通股與存託憑證。日線第一次來自 Yahoo Finance，之後每天用交易所的收盤行情接上；上市未滿 70 個交易日的沒有分數，不列入') + '}'
  $text = '{"rows":[' + "`n" + (@(@(('{' + ($parts -join ',') + '}'), (ConvertTo-RowJson $counts)) + @(if ($ex) { ConvertTo-RowJson $ex })) -join ",`n") + "`n" + '],"meta":[' + $meta + ']}'; [void]($text | ConvertFrom-Json)
  # A company that is no longer on the lists stays for two months, in case the lists were at fault
  $old = [int]$now.AddDays(-60).ToString('yyyyMMdd', $inv); $keep = [WideStock[]]@($all.get_Keys() | Sort-Object | Where-Object { $stocks.Contains($_) -or $all[$_].Last -ge $old } | ForEach-Object { $all[$_] })
  # Put in place only when it is whole: a run that is stopped half-way must not leave half a file for the next one to read
  $bars0 = Join-Path $OutDir 'bars.json'; [WideStock]::Save("$bars0.new", $keep); Move-Item "$bars0.new" $bars0 -Force
  $path = Join-Path $OutDir 'wide.json'; [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding $false))
  [ordered]@{ ok = $true; asOf = $asOf; rows = $n; file = $path; bytes = (Get-Item $path).Length; sha256 = (Get-FileHash $path -Algorithm SHA256).Hash.ToLower(); bars = $bars0; barsSha256 = (Get-FileHash $bars0 -Algorithm SHA256).Hash.ToLower(); warnings = @($warn) }
}

# ---------- More coins ----------
# The coins beside the 40 of crypto.json: among the 500 largest, traded for half a million dollars in 24 hours on Binance. In the form of wide.json, and the page treats them the same way:
#   coins.json      the list with the scores, without the columns only Taiwan has
#   coinbars.json   one line a coin, stored as bars/crypto-<symbol>
# Binance gives all the bars with every run, so nothing of the last run is needed but the names.
$coinLeast = 5e5
# Prices of coins can have five zeros behind the point
function ConvertTo-CoinList($List) { '[' + (@(foreach ($x in $List) { if ([double]::IsNaN($x)) { 'null' } else { $x.ToString('G10', $inv) } }) -join ',') + ']' }
function Update-Coins {
  $warn = New-Object Collections.ArrayList; $fail = New-Object Collections.ArrayList
  $pool = Read-Bars 'crypto'; if (-not $pool -or -not $pool['bench']) { throw 'the bars of Bitcoin are missing' }; $bd = $pool['bench'].d; $bc = $pool['bench'].c; $asOf = $bd[-1]
  $lists = Read-CoinLists; Start-Sleep -Seconds 3; $more = Get-Json 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=2' 20000
  $was = @{}; $old = (Get-LastGood 'coins')['stocks']; if ($old) { foreach ($c in $old.code) { $was[[string]$c] = 1 } }
  $skip = Select-HotCoins $lists; foreach ($s in $pool.Keys) { if (-not $skip.Contains($s)) { $skip[$s] = 1 } }
  $seen = Select-Coins (@($lists.coins) + @(foreach ($c in $more) { $c })) $lists 200 $coinLeast $skip $was
  foreach ($s in @($seen.Keys)) { if ($s -match '[/\\"\s]' -or $s -match '^\.') { $seen.Remove($s) } }   # cannot be the name of a document
  $items = @(Read-Coins $seen $lists.total $fail); if ($fail.Count -gt 0.1 * $seen.Count) { throw "no bars of $($fail.Count) of $($seen.Count) coins" }; if ($fail.Count) { [void]$warn.Add('no bars: ' + ($fail -join ' ')) }

  $words = [ordered]@{}; foreach ($k in 'code', 'name', 'abbr', 'board', 'sector', 'sub', 'themes', 'group', 'spark') { $words[$k] = New-Object Collections.Generic.List[string] }
  $cols = [ordered]@{}; foreach ($k in @('date', 'close', 'weight', 'was', 'wasSetup', 'value') + @($wideRate.Keys)) { $cols[$k] = New-Object Collections.Generic.List[double] }
  $young = 0; $stopped = 0; $lines = New-Object Collections.Generic.List[string]
  foreach ($x in $items) {
    Remove-After $x.bars ([string]$asOf); $n = $x.bars.d.Count; if (-not $n -or [int]$x.bars.d[$n - 1] -ne $asOf) { $stopped++; continue }; if ($n -le 70) { $young++; continue }
    $f = New-Object WideStock $x.meta.symbol; $f.Take($x.bars.d, $x.bars.o, $x.bars.h, $x.bars.l, $x.bars.c, $x.bars.v, 1, [int[]]@($asOf), $Bars); $i = $f.Count - 1
    $d = $f.Days(''); $h = $f.List('h'); $l = $f.List('l'); $c = $f.List('c'); $v = $f.List('v')
    $r = [SwingScore]::Rate($d, $h, $l, $c, $v, $bd, $bc, $i); if (-not $r) { $stopped++; continue }
    $w = [SwingScore]::Rate($d, $h, $l, $c, $v, $bd, $bc, $i - 1); $turned = $w -and ($r[2] -ne $w[2] -or ($r[2] -and $r[1] -ne $w[1]))
    $q = @($x.meta.symbol, $x.meta.name, '', 'crypto', $x.meta.sector, '', $x.meta.themes, '', $f.Spark(60)); $n = 0; foreach ($k in $words.Keys) { $words[$k].Add($q[$n++]) }
    $cols.date.Add($asOf); $cols.close.Add($c[$i]); $cols.weight.Add([Math]::Round($x.meta.weight, 6)); $cols.was.Add($(if ($turned) { $w[0] } else { [double]::NaN })); $cols.wasSetup.Add($(if ($turned) { $w[1] } else { [double]::NaN }))
    $sum = 0.0; for ($j = $i - 19; $j -le $i; $j++) { $sum += $v[$j] }; $cols.value.Add([Math]::Round($sum / 200, 1))   # mean of 20 days in US$10,000, the bars have thousands
    foreach ($k in $wideRate.Keys) { $cols[$k].Add($r[$wideRate[$k][0]]) }
    $lines.Add((Get-RowJson ([ordered]@{ symbol = 'crypto-' + $x.meta.symbol }) $x.bars))
  }
  $n = $lines.Count; if ($n -lt 30 -or $n -lt 0.5 * $was.Count) { throw "only $n more coins have a score, the last good file has $($was.Count)" }
  $counts = [ordered]@{ symbol = 'counts'; kind = 'counts'; market = 'crypto'; day = $asOf; before = $bd[-2]; listed = $seen.Count; rated = $n; waiting = 0; young = $young; stopped = $stopped }
  $parts = @('"symbol":"stocks","kind":"stocks","market":"crypto","setups":' + (ConvertTo-JsonList $wideSetups)) + @(foreach ($k in $words.Keys) { '"' + $k + '":' + (ConvertTo-JsonList $words[$k].ToArray()) }) + @(foreach ($k in $cols.Keys) { '"' + $k + '":' + (ConvertTo-CoinList $cols[$k]) })
  $meta = '{"label":' + (ConvertTo-JsonText '更多幣種') + ',"value":' + (ConvertTo-JsonText '市值前 500 名中，在 Binance 有 USDT 交易對且 24 小時成交 50 萬美元以上的幣種，排除穩定幣、包裝代幣、黃金代幣與股票代幣。上市未滿 70 天的沒有分數，不列入') + '}'
  $text = '{"rows":[' + "`n{" + ($parts -join ',') + "},`n" + (ConvertTo-RowJson $counts) + "`n" + '],"meta":[' + $meta + ']}'; [void]($text | ConvertFrom-Json)
  $utf8 = New-Object Text.UTF8Encoding $false; $bars0 = Join-Path $OutDir 'coinbars.json'; [IO.File]::WriteAllText($bars0, '{"rows":[' + "`n" + ($lines -join ",`n") + "`n]}", $utf8)
  $path = Join-Path $OutDir 'coins.json'; [IO.File]::WriteAllText($path, $text, $utf8)
  [ordered]@{ ok = $true; asOf = $asOf; rows = $n; file = $path; bytes = (Get-Item $path).Length; sha256 = (Get-FileHash $path -Algorithm SHA256).Hash.ToLower(); bars = $bars0; barsSha256 = (Get-FileHash $bars0 -Algorithm SHA256).Hash.ToLower(); warnings = @($warn) }
}


# ---------- Every larger company of the United States ----------
# About 2,400 that are worth a billion dollars or more, among them the pool of us.json. In the form of wide.json:
#   uswide.json   the list with the scores, the ex-dividend days and the result dates
#   usbars.json   one line a stock, stored as bars/us-<symbol>
# A dozen pages of Yahoo's screener have the last session of all of them. So the bars themselves are asked for once, and after that only in turn or when something does not fit together.
$usJoin = 1e9; $usStay = 7e8        # dollars a company is worth to join the list, and to stay on it
$usTrade = 1e6                      # dollars traded on an average day to join, half of it to stay
$usBatch = 1300; $usAgain = 100     # stocks whose bars one run fetches at most, and how many of them only in turn
$usUntil = 720                      # second of the run after which it fetches no more
$usFund = '\bFunds?\b|\bFd\b|\bTrust(,? Inc\.?)?(\||$)|\bTerm Trust\b|\bPhysical\b'   # asset managers with such a name are funds, or trusts that hold metal

function Read-Spy { if (-not $script:spy) { $script:spy = Read-Ssga 'spy' }; $script:spy }
# Every share on the American exchanges above the lower limit: its quote, and its sector and industry, both by symbol. Largest first, 250 a page.
# Now and then the pages leave some out, or have them without what they are worth or how much is traded. So the pages are read again until there are as many as Yahoo says,
# and who of $Known is still missing, or would leave for being too small, is asked for by name.
# unsure: the ones of those that got no answer. The others have left the exchanges, or are too small by now
function Test-Sized($q) { [double]$q.marketCap -gt 0 -and [double]$q.averageDailyVolume3Month -gt 0 -and [double]$q.regularMarketPrice -gt 0 }
function Test-Large($q) { [double]$q.marketCap -ge $usStay -and [double]$q.regularMarketPrice * [double]$q.averageDailyVolume3Month -ge 0.5 * $usTrade }
function Read-UsLists([string[]]$Known, $Warn) {
  $lists = @{ quotes = @{}; kinds = @{}; unsure = @{} }; $y = Get-YahooSession; $key = "crumb=$([Uri]::EscapeDataString($y.crumb))&lang=en-US&region=US&formatted=false"; $url = "https://query1.finance.yahoo.com/v1/finance/screener?$key"
  $places = 'NMS', 'NGM', 'NCM', 'NYQ', 'ASE', 'BTS'
  $fields = 'longName,shortName,marketCap,regularMarketOpen,regularMarketDayHigh,regularMarketDayLow,regularMarketPrice,regularMarketPreviousClose,regularMarketVolume,regularMarketTime,averageDailyVolume3Month,earningsTimestamp,earningsTimestampStart,isEarningsDateEstimate,corporateActions'
  $query = '{"operator":"AND","operands":[{"operator":"EQ","operands":["region","us"]},{"operator":"GT","operands":["intradaymarketcap",' + [long]$usStay + ']},{"operator":"OR","operands":[' + (@($places | ForEach-Object { '{"operator":"EQ","operands":["exchange","' + $_ + '"]}' }) -join ',') + ']}]}'
  try {
    foreach ($q in @(@('quotes', "&fields=$fields", ''), @('kinds', '&useRecordsResponse=true', ',"includeFields":["ticker","sector","industry"]'))) {
      $found = $lists[$q[0]]; $total = 0
      for ($pass = 1; $pass -le 3; $pass++) {
        if ($pass -gt 1) { [void]$Warn.Add("Yahoo's list of companies had the $($q[0]) of $($found.Count) of $total, read again"); Start-Sleep -Seconds 5 }
        for ($from = 0; $from -eq 0 -or ($from -lt $total -and $from -lt 9000); $from += 250) {
          $body = '{"size":250,"offset":' + $from + ',"sortField":"intradaymarketcap","sortType":"DESC","quoteType":"EQUITY","query":' + $query + ',"userId":"","userIdType":"guid"' + $q[2] + '}'
          for ($try = 1; ; $try++) {
            try { $a = $y.client.PostAsync($url + $q[1], (New-Object Net.Http.StringContent($body, [Text.Encoding]::UTF8, 'application/json'))).Result; $r = ([Text.Encoding]::UTF8.GetString($a.EnsureSuccessStatusCode().Content.ReadAsByteArrayAsync().Result) | ConvertFrom-Json).finance.result[0]; break }
            catch { if ($try -eq 3) { throw "Yahoo's list of companies: $($_.Exception.Message)" }; Start-Sleep -Seconds (3 * $try) }
          }
          $total = [Math]::Max($total, [int]$r.total); foreach ($x in $r.quotes) { $found[[string]$x.symbol] = $x }; foreach ($x in $r.records) { $found[[string]$x.ticker] = @([string]$x.sector, [string]$x.industry) }
        }
        if ($found.Count -ge $total) { break }
      }
    }
    $ask = @($Known | Where-Object { $_ -and -not (Test-Large $lists.quotes[$_]) } | Sort-Object -Unique); $back = 0
    for ($i = 0; $i -lt $ask.Count; $i += 100) {
      $part = @($ask[$i..([Math]::Min($i + 100, $ask.Count) - 1)])
      try {
        $r = ($y.client.GetStringAsync("https://query1.finance.yahoo.com/v7/finance/quote?symbols=$([Uri]::EscapeDataString($part -join ','))&fields=$fields&$key").Result | ConvertFrom-Json).quoteResponse.result
        foreach ($x in $r) { if ($places -contains $x.exchange -and $part -ccontains $x.symbol) { $full = Test-Sized $x; if ($full) { $back++ }; if ($full -or -not $lists.quotes.ContainsKey($x.symbol)) { $lists.quotes[[string]$x.symbol] = $x } } }
      } catch { foreach ($s in $part) { $lists.unsure[$s] = 1 } }
    }
    if ($ask.Count) { [void]$Warn.Add("$($ask.Count) known companies were not on Yahoo's list or looked too small: asked for by name, $back came back in full, $($lists.unsure.Count) got no answer, $(@($ask | Where-Object { $q = $lists.quotes[$_]; $q -and -not [double]$q.marketCap }).Count) have no market value, $(@($ask | Where-Object { $q = $lists.quotes[$_]; $q -and -not [double]$q.averageDailyVolume3Month }).Count) no volume, $(@($ask | Where-Object { -not $lists.quotes.ContainsKey($_) }).Count) are nowhere") }
  } finally { $y.client.Dispose() }
  $lists
}
# The ones the page gets: ordinary shares and depositary receipts that somebody trades. The pool and the members of the S&P 500 always belong to them.
# What Yahoo left out today is as it was in $Was, the last list: the sector of a company, or a whole company.
# Without a size a company is not small: it stays, and one that $Had, the stored bars, still has comes back. A new one waits
# get_Keys() and not .Keys all along: in a table by symbols that would be the entry of Keysight, KEYS
function Select-UsStocks($Lists, $Hot, $Weights, $Was, $Had, $Odd) {
  $out = @{}; $away = [MidpointRounding]::AwayFromZero
  foreach ($s in @($Hot.get_Keys()) + @($Lists.quotes.get_Keys()) + @($Lists.unsure.get_Keys() | Where-Object { $Was.ContainsKey($_) })) {
    if ($out.ContainsKey($s)) { continue }; $q = $Lists.quotes[$s]; $k = $Lists.kinds[$s]; $mine = $Hot[$s].row; $cap = [double]$q.marketCap; $price = [double]$q.regularMarketPrice
    if (-not $mine -and $q -and -not $Weights.ContainsKey($s)) {
      if ($s -cnotmatch '^[A-Z]{1,5}(-[A-Z])?$') { continue }   # longer ones are preferred shares, warrants and units
      $sized = Test-Sized $q
      if ($Was.ContainsKey($s) -or (-not $sized -and $Had.ContainsKey("us-$s"))) { if ($sized -and -not (Test-Large $q) -and -not $Lists.unsure.ContainsKey($s)) { continue } } elseif ($cap -lt $usJoin -or $price * [double]$q.averageDailyVolume3Month -lt $usTrade) { continue }
      if ($k -and ($k[1] -eq 'Shell Companies' -or ($k[1] -eq 'Asset Management' -and "$($q.longName)|$($q.shortName)" -match $usFund -and $q.longName -notmatch 'Lending'))) { continue }
    }
    $x = @{ code = $s; key = "us-$s"; hot = [bool]$mine; cap = $cap; q = $q; day = 0; time = 0; was = [double]$q.regularMarketPreviousClose; bar = $null }
    if ($mine) { $x.name = [string]$mine.name; $x.sector = [string]$mine.sector; $x.sub = [string]$mine.sub }
    else {
      $long = [string]$(if ($q.longName) { $q.longName } elseif ($q.shortName) { $q.shortName } elseif ($Was[$s].name) { $Was[$s].name } else { $s }); $x.name = Get-PlainName $long; if (-not $x.name) { $x.name = $long }
      $x.sector = ''; $x.sub = ''; if ($k) { if ($usSector.ContainsKey($k[0])) { $x.sector = $usSector[$k[0]] }; $x.sub = $k[1]; if ($usInd.ContainsKey($k[1])) { $x.sub = $usInd[$k[1]] } elseif ($k[1]) { [void]$Odd.Add($k[1]) } }
      if (-not $x.sector -and -not $x.sub -and $Was[$s]) { $x.sector = [string]$Was[$s].sector; $x.sub = [string]$Was[$s].sub }
    }
    # The last session, with the decimals the bars have
    if ($q.regularMarketTime) { $t = [long]$q.regularMarketTime + [long]$q.gmtOffSetMilliseconds / 1000; $x.day = [int][DateTimeOffset]::FromUnixTimeSeconds($t).ToString('yyyyMMdd', $inv); $x.time = $t % 86400 }
    $b = @(foreach ($p in $q.regularMarketOpen, $q.regularMarketDayHigh, $q.regularMarketDayLow, $price) { if ([double]$p -ge 1) { [Math]::Round([double]$p, 2, $away) } else { [double]::Parse((Format-Price ([double]$p)), $inv) } })
    if ($b[0] -gt 0 -and $b[1] -gt 0 -and $b[2] -gt 0 -and $b[3] -gt 0) { $x.bar = [double[]]@($b[0], [Math]::Max($b[1], [Math]::Max($b[0], $b[3])), [Math]::Min($b[2], [Math]::Min($b[0], $b[3])), $b[3], [double]$q.regularMarketVolume) }
    $out[$s] = $x
  }
  $codes = [string[]]@($out.get_Keys()); [Array]::Sort($codes, [StringComparer]::Ordinal); $all = [ordered]@{}; foreach ($s in $codes) { $all[$s] = $out[$s] }; $all
}
# Adds the newest session from the list, then fetches the bars that are missing or have to be looked at again
function Update-UsBars($All, $Stocks, [int[]]$Sessions, [int]$Today, $Warn) {
  $end = $Sessions[-1]; $recent = [int[]]@($Sessions | Select-Object -Last 10); $fix = @(); $lack = @(); $turn = @(); $new = @(); $rest = @(foreach ($s in $Stocks.get_Values()) { if (-not $s.hot) { $s } })
  # A quote is the close of that session only when it is of that day, and did not stop long before most of the others: then trade has been halted, or Yahoo is late. The bars will tell
  $times = @(foreach ($s in $rest) { if ($s.day -eq $end) { $s.time } } ) | Sort-Object; $least = if ($times) { @($times)[[Math]::Floor(@($times).Count / 2)] - 1800 } else { 0 }
  foreach ($s in $rest) {
    $f = $All[$s.key]; $f.Cut($end); if ($s.day -ne $end -or $s.time -lt $least) { $s.bar = $null }; if (-not $f.Count) { $new += $s; continue }
    # The close before is the one of the list, unless new shares have changed the scale or a dividend was taken off
    $off = if ($s.bar -and $f.Last -eq $Sessions[-2] -and $s.was -gt 0) { [Math]::Abs($s.was / $f.Close - 1) } else { 0 }
    if ($s.bar -and $off -lt 0.04) { $f.Quote($end, $s.bar, $Bars) }
    if ($f.Got -lt $Today -and ($off -gt 0.004 -or -not $f.Settled($f.Jump(20, 0.25)))) { $fix += $s } elseif ($f.Lacks($recent)) { $lack += $s } else { $turn += $s }
  }
  $large = { param($list) $list | Sort-Object { -$_.cap }, { $_.code } }
  $queue = @(@(& $large $fix) + @(& $large $lack) + @($turn | Sort-Object { $All[$_.key].Got }, { $_.code } | Select-Object -First $usAgain) + @(& $large $new) | Where-Object { $_ } | Select-Object -First $usBatch)
  $open = New-Object Collections.Generic.HashSet[string]; foreach ($d in $Sessions) { [void]$open.Add([string]$d) }; $n = 0; $fail = @()
  for ($i = 0; $i -lt $queue.Count; $i += 300) {
    if ($watch.Elapsed.TotalSeconds -gt $usUntil) { [void]$Warn.Add("no time for the bars of $($queue.Count - $i) stocks"); break }
    $part = @($queue[$i..([Math]::Min($i + 300, $queue.Count) - 1)]); try { $got = Get-Batch @($part | ForEach-Object { Get-YahooUrl $_.code }) } catch { [void]$Warn.Add($_.Exception.Message); break }
    foreach ($s in $part) {
      try {
        $url = Get-YahooUrl $s.code; if (-not $got.ContainsKey($url)) { throw 'no answer' }; $y = ConvertFrom-Yahoo ($got[$url] | ConvertFrom-Json) $now; $b = $y.bars; Remove-PhantomBar $b $open
        $f = $All[$s.key]; $f.Take($b.d, $b.o, $b.h, $b.l, $b.c, $b.v, 1, $Sessions, $Bars); $f.Got = $Today; $script:divs[$s.code] = $y.divs; if ($s.bar) { $f.Quote($end, $s.bar, $Bars) }; $n++
      } catch { $fail += $s.code }
    }
  }
  if ($fail.Count) { [void]$Warn.Add("no bars from Yahoo: $($fail.Count) ($(@($fail | Select-Object -First 10) -join ' '))") }
  [void]$Warn.Add("$n stocks taken from Yahoo, $($fix.Count) because of new shares, a dividend or a jump, $($lack.Count) because a session was missing")
}
# Ex-dividend days: the ones that came with the bars, the ones the last file has, and what the list announces
function Get-UsDividends($Stocks, $Was) {
  $map = @{}; $ny = $now.ToOffset([TimeSpan]::FromHours(-5)); $from = [int]$ny.AddDays(-380).ToString('yyyyMMdd', $inv); $today = [int]$ny.ToString('yyyyMMdd', $inv)
  $put = { param($Code, $Day, $Cash) $map["$Code $Day"] = @{ code = $Code; day = $Day; type = '息'; cash = $(if ($Cash -gt 0) { [double]$Cash } else { $null }); ref = $null } }
  if ($Was) { for ($i = 0; $i -lt $Was.code.Count; $i++) { $c = [string]$Was.code[$i]; $d = [int]$Was.day[$i]; if ($d -ge $from -and $d -le $today -and $Stocks.Contains($c) -and -not $script:divs.ContainsKey($c)) { & $put $c $d $Was.cash[$i] } } }
  foreach ($s in $Stocks.get_Values()) {
    foreach ($x in $s.q.corporateActions) { if ($x.meta.eventType -eq 'DIVIDEND') { & $put $s.code ([int][DateTimeOffset]::FromUnixTimeMilliseconds([long]$x.meta.dateEpochMs).ToOffset([TimeSpan]::FromHours(-4)).ToString('yyyyMMdd', $inv)) (ConvertTo-Num $x.meta.amount) } }
    foreach ($x in $script:divs[$s.code]) { if ($x -and [int]$x.day -ge $from) { & $put $s.code ([int]$x.day) $x.cash } }
  }
  New-Dividends 'us' $map
}
# The next result date of each within 60 days, as Get-MacroEarnings has it for the pool
function Get-UsResults($Stocks) {
  $from = $now.AddHours(-24).ToUnixTimeSeconds(); $to = $now.AddDays(60).ToUnixTimeSeconds(); $o = [ordered]@{ market = 'us'; code = @(); day = @(); estimate = @() }
  foreach ($s in $Stocks.get_Values()) {
    $t = @($s.q.earningsTimestamp, $s.q.earningsTimestampStart | Where-Object { $_ -and [long]$_ -ge $from -and [long]$_ -le $to } | Sort-Object)[0]; if (-not $t) { continue }
    $o.code += $s.code; $o.day += [int][DateTimeOffset]::FromUnixTimeSeconds([long]$t - 18000).ToString('yyyyMMdd', $inv); $o.estimate += [int][bool]$s.q.isEarningsDateEstimate
  }
  New-Row 'results-us' 'results' $o
}
function Update-UsWide {
  $warn = New-Object Collections.ArrayList; $today = [int]$now.ToOffset([TimeSpan]::FromHours(8)).ToString('yyyyMMdd', $inv)
  $hot = Read-Bars 'us'; if (-not $hot -or -not $hot['bench']) { throw 'the S&P 500 is missing' }; $bd = $hot['bench'].d; $bc = $hot['bench'].c; $hot.Remove('bench')
  $old = Get-LastGood 'uswide'; $list = $old['stocks']; $was = @{}; $weights = @{}; if ($list) { for ($i = 0; $i -lt $list.code.Count; $i++) { $was[[string]$list.code[$i]] = @{ name = $list.name[$i]; sector = $list.sector[$i]; sub = $list.sub[$i] }; if ($null -ne $list.weight[$i]) { $weights[[string]$list.code[$i]] = [double]$list.weight[$i] } } }
  try { $weights = (Read-Spy).weights } catch { [void]$warn.Add("weights of the last run: $($_.Exception.Message)") }
  $path = Find-Newest 'usbars'; $all = if ($path) { [WideStock]::Load($path) } else { New-Object 'Collections.Generic.Dictionary[string,WideStock]' }
  # Who has bars was on the list within two months. So one that got lost is asked for as well
  $known = @(@($was.get_Keys()) + @($weights.get_Keys()) + @(foreach ($k in $all.Keys) { $k.Substring(3) }) | Where-Object { -not $hot.Contains($_) })
  $odd = New-Object Collections.Generic.SortedSet[string]; $stocks = Select-UsStocks (Read-UsLists $known $warn) $hot $weights $was $all $odd; if ($odd.Count) { [void]$warn.Add('industries without a Chinese name: ' + ($odd -join '; ')) }
  $gone = @($ixOwn.us.get_Keys() | Where-Object { -not $stocks.Contains($_) } | Sort-Object); if ($gone.Count) { [void]$warn.Add('in themes.json but not among the American companies: ' + ($gone -join ' ')) }
  $left = @($was.get_Keys() | Where-Object { -not $stocks.Contains($_) } | Sort-Object); if ($left.Count) { [void]$warn.Add("$($left.Count) companies left the list, too small or no longer traded: $(@($left | Select-Object -First 20) -join ' ')") }
  $had = @($all.Values | Where-Object { $_.Count -gt 70 }).Count; foreach ($s in $stocks.get_Values()) { if (-not $all.ContainsKey($s.key)) { $all[$s.key] = New-Object WideStock $s.key } }
  # The pool has its bars already
  foreach ($c in $hot.get_Keys()) { $r = $hot[$c].row; $f = $all["us-$c"]; $f.Take([string[]]$r.d, [string[]]$r.o, [string[]]$r.h, [string[]]$r.l, [string[]]$r.c, [string[]]$r.v, 1, $bd, $Bars); $f.Got = $today }
  Update-UsBars $all $stocks $bd $today $warn

  # The newest day that most of them have. A stock without it does not trade at the moment, one with fewer than 71 bars has no score yet
  $rated = @(foreach ($s in $stocks.get_Values()) { if ($all[$s.key].Count -gt 70) { $s } }); if ($rated.Count -lt 150) { throw "only $($rated.Count) stocks have bars" }
  $asOf = [int](@($rated | Group-Object { $all[$_.key].Last } | Sort-Object { -$_.Count }, { -[int]$_.Name })[0].Name); $before = $bd[[Array]::BinarySearch($bd, $asOf) - 1]
  $words = [ordered]@{}; foreach ($k in 'code', 'name', 'board', 'sector', 'sub', 'themes', 'spark') { $words[$k] = New-Object Collections.Generic.List[string] }
  $cols = [ordered]@{}; foreach ($k in @('date', 'close', 'weight', 'was', 'wasSetup', 'value') + @($wideRate.Keys)) { $cols[$k] = New-Object Collections.Generic.List[double] }
  foreach ($s in $rated) {
    $f = $all[$s.key]; if ($f.Last -lt $asOf) { continue }; $d = $f.Days(''); $h = $f.List('h'); $l = $f.List('l'); $c = $f.List('c'); $v = $f.List('v'); $i = $d.Length - 1
    $r = [SwingScore]::Rate($d, $h, $l, $c, $v, $bd, $bc, $i); if (-not $r) { continue }
    $w = [SwingScore]::Rate($d, $h, $l, $c, $v, $bd, $bc, $i - 1); $turned = $w -and ($r[2] -ne $w[2] -or ($r[2] -and $r[1] -ne $w[1]))
    $member = $weights.ContainsKey($s.code); $q = @($s.code, $s.name, $(if ($member) { 'sp500' } else { 'other' }), $s.sector, $s.sub, (Join-Tags $s.sub $ixOwn.us[$s.code]), $f.Spark(60)); $n = 0; foreach ($k in $words.Keys) { $words[$k].Add($q[$n++]) }
    $cols.date.Add($asOf); $cols.close.Add($c[$i]); $cols.weight.Add($(if ($member) { $weights[$s.code] } else { [double]::NaN })); $cols.value.Add($f.Turnover(1e4))
    $cols.was.Add($(if ($turned) { $w[0] } else { [double]::NaN })); $cols.wasSetup.Add($(if ($turned) { $w[1] } else { [double]::NaN })); foreach ($k in $wideRate.Keys) { $cols[$k].Add($r[$wideRate[$k][0]]) }
  }
  $n = $cols.close.Count; if ($n -lt 150 -or $n -lt 0.9 * $had) { throw "only $n stocks have a score, the last good file has bars of $had" }
  $waiting = 0; $young = 0; foreach ($s in $stocks.get_Values()) { $i = $all[$s.key].Count; if (-not $i) { $waiting++ } elseif ($i -le 70) { $young++ } }
  $counts = [ordered]@{ symbol = 'counts'; kind = 'counts'; market = 'us'; day = $asOf; before = $before; listed = $stocks.Count; rated = $n; waiting = $waiting; young = $young; stopped = $stocks.Count - $n - $waiting - $young }
  if ($waiting) { [void]$warn.Add("$waiting of $($stocks.Count) stocks still have no bars, the next runs fetch them") }
  $digits = @{ date = 0; close = 6; weight = 6; was = 0; wasSetup = 0; value = 1 }; foreach ($k in $wideRate.Keys) { $digits[$k] = $wideRate[$k][1] }
  $parts = @('"symbol":"stocks","kind":"stocks","market":"us","setups":' + (ConvertTo-JsonList $wideSetups)) + @(foreach ($k in $words.Keys) { '"' + $k + '":' + (ConvertTo-JsonList $words[$k].ToArray()) }) + @(foreach ($k in $cols.Keys) { '"' + $k + '":[' + [WideStock]::Join($cols[$k], $digits[$k]) + ']' })
  $meta = '{"label":' + (ConvertTo-JsonText '全部美股') + ',"value":' + (ConvertTo-JsonText '在美國掛牌、市值 10 億美元以上的公司與存託憑證，加上 S&P 500 的全部成分股。名單與每天的收盤行情來自 Yahoo Finance；不含 ETF、封閉型基金、特別股，以及平均一天成交不到 100 萬美元的。上市未滿 70 個交易日的沒有分數，不列入') + '}'
  $text = '{"rows":[' + "`n" + ((('{' + ($parts -join ',') + '}'), (ConvertTo-RowJson $counts), (ConvertTo-RowJson (Get-UsDividends $stocks $old['dividend-us'])), (ConvertTo-RowJson (Get-UsResults $stocks))) -join ",`n") + "`n" + '],"meta":[' + $meta + ']}'; [void]($text | ConvertFrom-Json)
  # A company that is no longer on the list stays for two months, in case the list was at fault
  $least = [int]$now.AddDays(-60).ToString('yyyyMMdd', $inv); $codes = [string[]]@(foreach ($k in $all.Keys) { if ($stocks.Contains($k.Substring(3)) -or $all[$k].Last -ge $least) { $k } }); [Array]::Sort($codes, [StringComparer]::Ordinal)
  $bars0 = Join-Path $OutDir 'usbars.json'; [WideStock]::Save("$bars0.new", [WideStock[]]@(foreach ($k in $codes) { $all[$k] })); Move-Item "$bars0.new" $bars0 -Force
  $path = Join-Path $OutDir 'uswide.json'; [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding $false))
  [ordered]@{ ok = $true; asOf = $asOf; rows = $n; file = $path; bytes = (Get-Item $path).Length; sha256 = (Get-FileHash $path -Algorithm SHA256).Hash.ToLower(); bars = $bars0; barsSha256 = (Get-FileHash $bars0 -Algorithm SHA256).Hash.ToLower(); warnings = @($warn) }
}
