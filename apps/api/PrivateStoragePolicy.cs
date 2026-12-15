namespace BullionIQ.Api;

public static class PrivateStoragePolicy
{
    private static StringComparison Comparison => OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;

    private static bool Inside(string path, string root) =>
        string.Equals(path, root, Comparison) ||
        path.StartsWith(Path.EndsInDirectorySeparator(root) ? root : root + Path.DirectorySeparatorChar, Comparison);

    public static string Validate(string path, string contentRoot, string? webRoot)
    {
        if (string.IsNullOrWhiteSpace(path) || !Path.IsPathFullyQualified(path))
            throw new InvalidOperationException("Configure an absolute private JSON storage directory.");
        var candidate = Path.TrimEndingDirectorySeparator(Path.GetFullPath(path));
        var content = Path.TrimEndingDirectorySeparator(Path.GetFullPath(contentRoot));
        var repository = content;
        for (var parent = new DirectoryInfo(content); parent is not null; parent = parent.Parent)
        {
            if (Directory.Exists(Path.Combine(parent.FullName, ".git")) || File.Exists(Path.Combine(parent.FullName, ".git")))
            {
                repository = parent.FullName;
                break;
            }
        }
        var publicRoots = new[] { content, repository, webRoot };
        if (publicRoots.Where(root => !string.IsNullOrWhiteSpace(root)).Any(root =>
        {
            var full = Path.TrimEndingDirectorySeparator(Path.GetFullPath(root!));
            return Inside(candidate, full) || Inside(full, candidate);
        }))
            throw new InvalidOperationException("JSON storage must be outside application, repository and web roots.");
        // Reject directory symlinks/reparse points in the existing storage path.
        // The operator must still provision a private directory with restrictive permissions.
        for (var item = new DirectoryInfo(candidate); item is not null; item = item.Parent)
        {
            if (item.Exists && (item.Attributes & FileAttributes.ReparsePoint) != 0)
                throw new InvalidOperationException("JSON storage cannot use symbolic directory links.");
        }
        return candidate;
    }
}
