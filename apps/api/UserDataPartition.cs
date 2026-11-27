namespace BullionIQ.Api;

public static class UserDataPartition
{
    public static string ForUser(string userId)
    {
        if (string.IsNullOrWhiteSpace(userId))
            throw new ArgumentException("A verified user ID is required.", nameof(userId));

        return userId;
    }
}
