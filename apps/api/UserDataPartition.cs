namespace BullionIQ.Api;

public static class UserDataPartition
{
    public const string RequiredPath = "/userId";

    public static void ValidateContainerPath(string? partitionPath)
    {
        if (!string.Equals(partitionPath, RequiredPath, StringComparison.Ordinal))
            throw new InvalidOperationException("The user data container must use the exact /userId partition key.");
    }

    public static string ForUser(string userId)
    {
        if (string.IsNullOrWhiteSpace(userId))
            throw new ArgumentException("A verified user ID is required.", nameof(userId));

        return userId;
    }
}
