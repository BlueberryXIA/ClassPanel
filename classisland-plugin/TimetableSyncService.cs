using System.Globalization;
using System.Net.Http.Json;
using System.Text.Json;
using Avalonia.Threading;
using ClassIsland.Core.Abstractions.Services;
using ClassIsland.Shared.Models.Profile;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace ClassIsland.ClassNestSync;

/// <summary>
/// 轮询班级小窝大屏客户端的本地课表接口，并把它转换成 ClassIsland 的课表。
/// </summary>
public sealed class TimetableSyncService : BackgroundService
{
    private const string PlanPrefix = "[班级小窝]";
    private const string DefaultEndpoint = "http://127.0.0.1:32123/timetable";
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(15);

    private readonly IProfileService _profileService;
    private readonly ILessonsService _lessonsService;
    private readonly ILogger<TimetableSyncService> _logger;
    private readonly HttpClient _httpClient = new() { Timeout = TimeSpan.FromSeconds(5) };
    private string? _lastSignature;

    public TimetableSyncService(
        IProfileService profileService,
        ILessonsService lessonsService,
        ILogger<TimetableSyncService> logger)
    {
        _profileService = profileService;
        _lessonsService = lessonsService;
        _logger = logger;
    }

    private static string Endpoint =>
        Environment.GetEnvironmentVariable("CLASSNEST_TIMETABLE_URL") is { Length: > 0 } url
            ? url
            : DefaultEndpoint;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await Task.Delay(TimeSpan.FromSeconds(3), stoppingToken);
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await SyncOnceAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (HttpRequestException ex)
            {
                _logger.LogDebug(ex, "班级小窝大屏客户端未运行或无法连接：{Endpoint}", Endpoint);
            }
            catch (JsonException ex)
            {
                _logger.LogWarning(ex, "班级小窝课表数据格式不正确。");
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "同步班级小窝课表失败。");
            }

            try
            {
                await Task.Delay(PollInterval, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }
    }

    private async Task SyncOnceAsync(CancellationToken cancellationToken)
    {
        using var response = await _httpClient.GetAsync(Endpoint, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            _logger.LogDebug("班级小窝课表接口返回 {StatusCode}", (int)response.StatusCode);
            return;
        }

        var payload = await response.Content.ReadFromJsonAsync<BigScreenTimetable>(cancellationToken: cancellationToken);
        if (payload?.Week is not { Count: > 0 })
        {
            return;
        }

        var signature = JsonSerializer.Serialize(new { payload.ClassName, payload.Week });
        if (signature == _lastSignature)
        {
            return;
        }

        await Dispatcher.UIThread.InvokeAsync(() =>
        {
            Apply(payload);
            _lastSignature = signature;
        });
    }

    private void Apply(BigScreenTimetable source)
    {
        var profile = _profileService.Profile;
        var oldPlanIds = profile.ClassPlans
            .Where(pair => pair.Value.Name.StartsWith(PlanPrefix, StringComparison.Ordinal))
            .Select(pair => pair.Key)
            .ToList();
        foreach (var id in oldPlanIds)
        {
            profile.ClassPlans.Remove(id);
        }

        var oldLayoutIds = profile.TimeLayouts
            .Where(pair => pair.Value.Name.StartsWith(PlanPrefix, StringComparison.Ordinal))
            .Select(pair => pair.Key)
            .ToList();
        foreach (var id in oldLayoutIds)
        {
            profile.TimeLayouts.Remove(id);
        }

        var subjectIds = new Dictionary<string, Guid>(StringComparer.Ordinal);

        Guid EnsureSubject(string name, string teacher)
        {
            name = string.IsNullOrWhiteSpace(name) ? "未设置" : name.Trim();
            teacher = teacher?.Trim() ?? "";
            var existing = profile.Subjects.FirstOrDefault(pair => pair.Value.Name == name);
            if (existing.Value != null)
            {
                if (!string.IsNullOrWhiteSpace(teacher) && existing.Value.TeacherName != teacher)
                {
                    existing.Value.TeacherName = teacher;
                }
                return existing.Key;
            }

            var subject = new Subject
            {
                Name = name,
                Initial = name[..1],
                TeacherName = teacher
            };
            var id = Guid.NewGuid();
            profile.Subjects[id] = subject;
            return id;
        }

        foreach (var day in source.Week.OrderBy(day => day.Weekday))
        {
            if (day.Slots is not { Count: > 0 })
            {
                continue;
            }

            var classSlots = new List<(BigScreenSlot Slot, Guid SubjectId)>();
            var layout = new TimeLayout
            {
                Name = $"{PlanPrefix} {(string.IsNullOrWhiteSpace(day.Label) ? $"周{day.Weekday}" : day.Label)}"
            };

            foreach (var slot in day.Slots.OrderBy(slot => ParseTime(slot.Start)))
            {
                if (!TryParseTime(slot.Start, out var start) || !TryParseTime(slot.End, out var end) || end <= start)
                {
                    continue;
                }

                var isBreak = slot.Kind is "break" or "lunch";
                var item = new TimeLayoutItem
                {
                    StartTime = start,
                    EndTime = end,
                    TimeType = isBreak ? 1 : 0
                };

                if (isBreak)
                {
                    item.BreakName = slot.Kind == "lunch"
                        ? (string.IsNullOrWhiteSpace(slot.Label) ? "午休" : slot.Label)
                        : (string.IsNullOrWhiteSpace(slot.Label) ? "课间" : slot.Label);
                }
                else
                {
                    var subjectName = slot.Kind == "selfstudy"
                        ? "自习"
                        : (string.IsNullOrWhiteSpace(slot.Subject) ? "未设置" : slot.Subject);
                    classSlots.Add((slot, EnsureSubject(subjectName, slot.Teacher ?? "")));
                }

                layout.Layouts.Add(item);
            }

            if (layout.Layouts.Count == 0)
            {
                continue;
            }

            var layoutId = Guid.NewGuid();
            profile.TimeLayouts[layoutId] = layout;

            var plan = new ClassPlan
            {
                Name = $"{PlanPrefix} {(string.IsNullOrWhiteSpace(day.Label) ? $"周{day.Weekday}" : day.Label)}",
                TimeLayoutId = layoutId,
                TimeRule = new TimeRule
                {
                    WeekDay = day.Weekday == 7 ? 0 : day.Weekday
                }
            };

            // 在加入 Profile 之前填充 Classes，避免 RefreshClassesList 在逐个添加时反复补齐空课程。
            foreach (var (_, subjectId) in classSlots)
            {
                plan.Classes.Add(new ClassInfo { SubjectId = subjectId, IsEnabled = true });
            }

            profile.ClassPlans[Guid.NewGuid()] = plan;
        }

        _profileService.SaveProfile();

        var currentPlan = _lessonsService.CurrentClassPlan;
        if (currentPlan is null || currentPlan.Name.StartsWith(PlanPrefix, StringComparison.Ordinal))
        {
            var plan = _lessonsService.GetClassPlanByDate(DateTime.Now);
            if (plan != null)
            {
                _lessonsService.CurrentClassPlan = plan;
            }
        }

        _logger.LogInformation("已同步班级小窝课表：{ClassName}", source.ClassName);
    }

    private static TimeSpan ParseTime(string? value)
    {
        return TryParseTime(value, out var time) ? time : TimeSpan.MaxValue;
    }

    private static bool TryParseTime(string? value, out TimeSpan time)
    {
        if (TimeSpan.TryParseExact(value?.Trim(), @"hh\:mm", CultureInfo.InvariantCulture, out time))
        {
            return true;
        }
        return TimeSpan.TryParse(value, CultureInfo.InvariantCulture, out time);
    }

}

public sealed class BigScreenTimetable
{
    public string ClassName { get; set; } = "";
    public List<BigScreenDay> Week { get; set; } = [];
}

public sealed class BigScreenDay
{
    public int Weekday { get; set; }
    public string Label { get; set; } = "";
    public string? TemplateName { get; set; }
    public List<BigScreenSlot> Slots { get; set; } = [];
}

public sealed class BigScreenSlot
{
    public string? Start { get; set; }
    public string? End { get; set; }
    public string? Kind { get; set; }
    public string? Subject { get; set; }
    public string? Teacher { get; set; }
    public string? Label { get; set; }
}
